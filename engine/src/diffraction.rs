use phasesmith_crystallography::{
    calculate_p1_values, IntegratedIntensityCorrectionModel, P1BatchView,
    PreparedNeutronScattering, PreparedXrayScattering, UnitCell,
};
use serde::Deserialize;
use serde_json::{json, Value};

/// Neutral-atom Mott–Bethe prefactor m₀e² / (8πε₀h²) = 1 / (8π²a₀) in Å⁻¹.
const MOTT_BETHE_SCALE: f64 = 0.023_933_650_833_969_83;

#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Probe {
    #[default]
    Xray,
    Neutron,
    Electron,
}

#[derive(Deserialize)]
struct Atom {
    frac: [f64; 3],
    element: String,
    occupancy: f64,
    #[serde(rename = "uIso")]
    u_iso: Option<f64>,
    #[serde(rename = "uStar")]
    u_star: Option<[f64; 6]>,
}

#[derive(Deserialize)]
struct Reflections {
    cell: [f64; 6],
    atoms: Vec<Atom>,
    hkl: Vec<[i32; 3]>,
    detail: bool,
    powder_wavelength: Option<f64>,
    #[serde(default)]
    probe: Probe,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Request {
    Reflections(Reflections),
    Factor {
        element: String,
        s: f64,
        #[serde(default)]
        probe: Probe,
    },
}

fn xray_species(element: &str) -> &str {
    if element == "D" {
        "H"
    } else {
        element
    }
}

fn neutron_species(element: &str) -> &str {
    if element == "D" {
        "H-2"
    } else {
        element
    }
}

enum ScatteringModel {
    Xray(PreparedXrayScattering),
    Neutron(PreparedNeutronScattering),
    Electron {
        xray: PreparedXrayScattering,
        f0: Vec<f64>,
        f_limit: Vec<f64>,
    },
}

impl ScatteringModel {
    fn new<'a>(
        probe: Probe,
        elements: impl IntoIterator<Item = &'a str>,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        match probe {
            Probe::Xray => Ok(Self::Xray(PreparedXrayScattering::new(
                elements.into_iter().map(xray_species),
            )?)),
            Probe::Neutron => Ok(Self::Neutron(PreparedNeutronScattering::new(
                elements.into_iter().map(neutron_species),
            )?)),
            Probe::Electron => {
                let xray = PreparedXrayScattering::new(elements.into_iter().map(xray_species))?;
                let f0 = xray.evaluate(&[0.0])?.real;
                let s_eps = 1e-3;
                let f_eps = xray.evaluate(&[s_eps])?.real;
                let f_limit = f0
                    .iter()
                    .zip(&f_eps)
                    .map(|(a, b)| MOTT_BETHE_SCALE * (a - b).max(0.0) / (s_eps * s_eps))
                    .collect();
                Ok(Self::Electron { xray, f0, f_limit })
            }
        }
    }

    fn evaluate(
        &self,
        s: &[f64],
    ) -> Result<(Vec<f64>, Vec<f64>), Box<dyn std::error::Error>> {
        match self {
            Self::Xray(model) => {
                let batch = model.evaluate(s)?;
                Ok((batch.real, batch.imag))
            }
            Self::Neutron(model) => {
                let batch = model.evaluate(s)?;
                Ok((batch.real, batch.imag))
            }
            Self::Electron { xray, f0, f_limit } => {
                let mut batch = xray.evaluate(s)?;
                let count = f0.len();
                for (row, &sv) in s.iter().enumerate() {
                    let start = row * count;
                    if sv < 1e-4 {
                        batch.real[start..start + count].copy_from_slice(f_limit);
                    } else {
                        let inv_s2 = MOTT_BETHE_SCALE / (sv * sv);
                        for site in 0..count {
                            let fx = batch.real[start + site];
                            batch.real[start + site] = (f0[site] - fx).max(0.0) * inv_s2;
                        }
                    }
                }
                Ok((batch.real, batch.imag))
            }
        }
    }
}

pub fn calculate(input: &[u8]) -> Result<Value, Box<dyn std::error::Error>> {
    let request = serde_json::from_slice::<Request>(input)?;
    let request = match request {
        Request::Reflections(batch) => batch,
        Request::Factor { element, s, probe } => {
            let scattering = ScatteringModel::new(probe, [element.as_str()])?;
            let (real, _) = scattering.evaluate(&[s])?;
            return Ok(json!(real[0]));
        }
    };
    let [a_angstrom, b_angstrom, c_angstrom, alpha_deg, beta_deg, gamma_deg] = request.cell;
    let cell = UnitCell {
        a_angstrom,
        b_angstrom,
        c_angstrom,
        alpha_deg,
        beta_deg,
        gamma_deg,
    };
    let geometry = cell.geometry()?;
    let count = request.atoms.len();
    if count == 0 || (request.detail && request.hkl.len() != 1) {
        return Err("Expected occupied atoms and one reflection for a detailed result".into());
    }
    // CIF import has already expanded the sites, including special positions.
    let xyz: Vec<_> = request.atoms.iter().map(|a| a.frac).collect();
    let occupancy: Vec<_> = request.atoms.iter().map(|a| a.occupancy).collect();
    let u_iso = vec![0.; count];
    let scattering = ScatteringModel::new(
        request.probe,
        request.atoms.iter().map(|a| a.element.as_str()),
    )?;
    let mut strengths = Vec::with_capacity(request.hkl.len());
    // Bound reflection × site arrays for large unit cells.
    for hkls in request.hkl.chunks((131_072 / count).max(1)) {
        let q2: Vec<_> = hkls.iter().map(|h| geometry.q_squared(*h)).collect();
        let s: Vec<_> = q2.iter().map(|q| q.sqrt() / 2.).collect();
        let (mut real, mut imag) = scattering.evaluate(&s)?;
        // Fold displacement into each atomic amplitude before summing. The
        // detailed view receives these same attenuated amplitudes.
        for (row, hkl) in hkls.iter().enumerate() {
            let [h, k, l] = hkl.map(f64::from);
            for (site, atom) in request.atoms.iter().enumerate() {
                let variance = match atom.u_star {
                    Some([xx, yy, zz, yz, xz, xy]) => {
                        h * h * xx
                            + k * k * yy
                            + l * l * zz
                            + 2. * (k * l * yz + h * l * xz + h * k * xy)
                    }
                    None => atom.u_iso.unwrap_or_default() * q2[row],
                };
                let attenuation = (-2. * std::f64::consts::PI.powi(2) * variance.max(0.)).exp();
                real[row * count + site] *= attenuation;
                imag[row * count + site] *= attenuation;
            }
        }
        let values = calculate_p1_values(
            cell,
            P1BatchView {
                hkl: hkls,
                fractional_xyz: &xyz,
                occupancy: &occupancy,
                u_iso_angstrom2: &u_iso,
                scattering_real: &real,
                scattering_imag: &imag,
                scale: 1.,
            },
        )?;
        let correction = request
            .powder_wavelength
            .map(|wavelength_angstrom| {
                let model = match request.probe {
                    Probe::Xray => IntegratedIntensityCorrectionModel::BraggBrentanoUnpolarizedLp {
                        wavelength_angstrom,
                    },
                    Probe::Neutron | Probe::Electron => {
                        IntegratedIntensityCorrectionModel::ConstantWavelengthNeutronLorentz {
                            wavelength_angstrom,
                        }
                    }
                };
                model.evaluate(&q2)
            })
            .transpose()?;
        for (i, f) in real.chunks_exact(count).enumerate() {
            let scale: f64 = f
                .iter()
                .zip(&occupancy)
                .map(|(f, occ)| (f * occ).abs())
                .sum();
            let f2 = if values.intensity[i] <= scale * scale * 1e-12 {
                0.
            } else {
                values.intensity[i]
            };
            if request.detail {
                return Ok(
                    json!({"f2": f2, "re":values.f_real[i], "im":values.f_imag[i],
                    "factors": f, "d":1./q2[i].sqrt()}),
                );
            }
            strengths.push(f2 * correction.as_ref().map_or(1., |c| c.values[i]));
        }
    }
    Ok(json!(strengths))
}
