use std::cell::RefCell;
use std::f64::consts::PI;

use phasesmith_crystallography::{
    blackman_two_beam_factor, calculate_p1_values, ElectronBeam, ElectronP1SitesView,
    IntegratedIntensityCorrectionModel, P1BatchView, PreparedElectronCrystal,
    PreparedElectronScattering, PreparedNeutronScattering, PreparedSaedOrientation,
    PreparedXrayScattering, SaedGeometry, SaedMode, UnitCell,
};
use serde::Deserialize;
use serde_json::{json, Value};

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

const fn default_true() -> bool {
    true
}

#[derive(Deserialize)]
struct SaedRequest {
    cell: [f64; 6],
    atoms: Vec<Atom>,
    #[serde(default)]
    centering_translations: Vec<[f64; 3]>,
    wavelength: f64,
    orientation: [[f64; 3]; 3],
    incident: [f64; 3],
    foil_normal: [f64; 3],
    g_max: f64,
    s_max: f64,
    thickness_nm: f64,
    #[serde(default = "default_true")]
    dynamical: bool,
    max_beams: Option<usize>,
}

#[derive(Deserialize)]
struct Reflections {
    cell: [f64; 6],
    atoms: Vec<Atom>,
    hkl: Vec<[i32; 3]>,
    detail: bool,
    powder_wavelength: Option<f64>,
    #[serde(default)]
    wavelength: Option<f64>,
    #[serde(default)]
    thickness_nm: Option<f64>,
    #[serde(default)]
    probe: Probe,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Request {
    Saed(SaedRequest),
    Reflections(Reflections),
    Factor {
        element: String,
        s: f64,
        #[serde(default)]
        probe: Probe,
        #[serde(default)]
        wavelength: Option<f64>,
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

fn electron_species(element: &str) -> &str {
    match element {
        "D" | "H-2" | "H-3" => "H",
        other => other,
    }
}

enum ScatteringModel {
    Xray(PreparedXrayScattering),
    Neutron(PreparedNeutronScattering),
    Electron(PreparedElectronScattering),
}

impl ScatteringModel {
    fn new<'a>(
        probe: Probe,
        elements: impl IntoIterator<Item = &'a str>,
        wavelength: Option<f64>,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        match probe {
            Probe::Xray => Ok(Self::Xray(PreparedXrayScattering::new(
                elements.into_iter().map(xray_species),
            )?)),
            Probe::Neutron => Ok(Self::Neutron(PreparedNeutronScattering::new(
                elements.into_iter().map(neutron_species),
            )?)),
            Probe::Electron => {
                let model =
                    PreparedElectronScattering::new(elements.into_iter().map(electron_species))?;
                let model = if let Some(wl) = wavelength {
                    let beam = ElectronBeam::from_wavelength_angstrom(wl)?;
                    model.with_relativistic_gamma(beam.relativistic_gamma())?
                } else {
                    model
                };
                Ok(Self::Electron(model))
            }
        }
    }

    fn evaluate(&self, s: &[f64]) -> Result<(Vec<f64>, Vec<f64>), Box<dyn std::error::Error>> {
        let batch = match self {
            Self::Xray(model) => model.evaluate(s)?,
            Self::Neutron(model) => model.evaluate(s)?,
            Self::Electron(model) => model.evaluate(s)?,
        };
        Ok((batch.real, batch.imag))
    }
}

#[derive(Clone, PartialEq, Eq)]
struct AtomBits {
    frac: [u64; 3],
    element: String,
    occupancy: u64,
    u_iso: Option<u64>,
    u_star: Option<[u64; 6]>,
}

#[derive(Clone, PartialEq, Eq)]
struct CrystalKey {
    cell: [u64; 6],
    atoms: Vec<AtomBits>,
    centering: Vec<[u64; 3]>,
}

fn canon_bits(x: f64) -> u64 {
    (if x == 0.0 { 0.0 } else { x }).to_bits()
}

impl CrystalKey {
    fn from_saed(req: &SaedRequest) -> Self {
        Self {
            cell: req.cell.map(canon_bits),
            atoms: req
                .atoms
                .iter()
                .map(|a| AtomBits {
                    frac: a.frac.map(canon_bits),
                    element: a.element.clone(),
                    occupancy: canon_bits(a.occupancy),
                    u_iso: a.u_iso.map(canon_bits),
                    u_star: a.u_star.map(|t| t.map(canon_bits)),
                })
                .collect(),
            centering: req
                .centering_translations
                .iter()
                .map(|t| t.map(canon_bits))
                .collect(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct OrientationKey {
    crystal_gen: u64,
    wavelength: u64,
    orientation: [[u64; 3]; 3],
    incident: [u64; 3],
    foil_normal: [u64; 3],
    g_max: u64,
    s_max: u64,
    mode: SaedMode,
}

#[derive(Default)]
struct SaedCache {
    crystal_gen: u64,
    crystal: Option<(CrystalKey, PreparedElectronCrystal)>,
    orientation: Option<(OrientationKey, PreparedSaedOrientation)>,
}

thread_local! {
    static SAED_CACHE: RefCell<SaedCache> = RefCell::default();
}

fn calculate_saed(req: &SaedRequest) -> Result<Value, Box<dyn std::error::Error>> {
    if !req.thickness_nm.is_finite() || req.thickness_nm < 0.0 {
        return Err("Foil thickness must be finite and non-negative.".into());
    }
    let thickness_angstrom = req.thickness_nm * 10.0;
    let beam = ElectronBeam::from_wavelength_angstrom(req.wavelength)?;
    let mode = if req.dynamical {
        SaedMode::DynamicalBlochWave {
            max_beams: req.max_beams.unwrap_or(80).clamp(2, 160),
        }
    } else {
        SaedMode::KinematicalThinFoil
    };
    let geometry = SaedGeometry {
        beam,
        orientation_matrix: req.orientation,
        incident_direction_lab: req.incident,
        foil_normal_lab: req.foil_normal,
        g_max_inv_angstrom: req.g_max,
        s_max_inv_angstrom: req.s_max,
        mode,
    };

    let crystal_key = CrystalKey::from_saed(req);
    let pattern = SAED_CACHE.with_borrow_mut(|cache| -> Result<_, Box<dyn std::error::Error>> {
        let needs_crystal = cache
            .crystal
            .as_ref()
            .is_none_or(|(key, _)| key != &crystal_key);
        if needs_crystal {
            let [a_angstrom, b_angstrom, c_angstrom, alpha_deg, beta_deg, gamma_deg] = req.cell;
            let cell = UnitCell {
                a_angstrom,
                b_angstrom,
                c_angstrom,
                alpha_deg,
                beta_deg,
                gamma_deg,
            };
            let xyz: Vec<[f64; 3]> = req.atoms.iter().map(|a| a.frac).collect();
            let species: Vec<&str> = req
                .atoms
                .iter()
                .map(|a| electron_species(a.element.as_str()))
                .collect();
            let occupancy: Vec<f64> = req.atoms.iter().map(|a| a.occupancy).collect();
            let u_iso: Vec<f64> = req
                .atoms
                .iter()
                .map(|a| {
                    let u = a.u_iso.unwrap_or_default();
                    if !u.is_finite() || u < 0.0 {
                        Err("Atomic displacement parameter U_iso must be finite and non-negative.")
                    } else {
                        Ok(u)
                    }
                })
                .collect::<Result<Vec<_>, _>>()?;
            let u_star: Vec<Option<[f64; 6]>> = req.atoms.iter().map(|a| a.u_star).collect();
            let crystal = PreparedElectronCrystal::from_p1_sites(
                cell,
                ElectronP1SitesView {
                    fractional_xyz: &xyz,
                    species: &species,
                    occupancy: &occupancy,
                    u_iso_angstrom2: &u_iso,
                    u_star: Some(&u_star),
                    centering_translations: &req.centering_translations,
                },
            )?;
            cache.crystal_gen = cache.crystal_gen.wrapping_add(1);
            cache.crystal = Some((crystal_key, crystal));
            cache.orientation = None;
        }

        let orient_key = OrientationKey {
            crystal_gen: cache.crystal_gen,
            wavelength: canon_bits(req.wavelength),
            orientation: req.orientation.map(|row| row.map(canon_bits)),
            incident: req.incident.map(canon_bits),
            foil_normal: req.foil_normal.map(canon_bits),
            g_max: canon_bits(req.g_max),
            s_max: canon_bits(req.s_max),
            mode,
        };
        let needs_orient = cache
            .orientation
            .as_ref()
            .is_none_or(|(key, _)| key != &orient_key);
        if needs_orient {
            let (_, crystal) = cache.crystal.as_mut().expect("crystal initialized");
            let prepared = crystal.prepare_saed(geometry)?;
            cache.orientation = Some((orient_key, prepared));
        }
        let (_, prepared) = cache.orientation.as_ref().expect("orientation initialized");
        Ok(prepared.evaluate_at_thickness(thickness_angstrom)?)
    })?;

    let mut direct_intensity = 1.0_f64;
    let mut beams = Vec::with_capacity(pattern.beams.len().saturating_sub(1));
    for item in &pattern.beams {
        if item.hkl == [0, 0, 0] {
            direct_intensity = item.intensity;
            continue;
        }
        let visible = if thickness_angstrom > 0.0 {
            item.intensity > 1.0e-8
        } else {
            item.f_kin_squared_angstrom2 > 0.0
        };
        if !visible {
            continue;
        }
        let xi_nm = item
            .extinction_distance_angstrom
            .is_finite()
            .then_some(item.extinction_distance_angstrom * 0.1);
        beams.push(json!({
            "hkl": item.hkl,
            "g": item.g_lab_inv_angstrom,
            "d": item.d_angstrom,
            "twoTheta": item.two_theta_deg,
            "sg": item.excitation_error_inv_angstrom,
            "f2": item.f_kin_squared_angstrom2,
            "xiNm": xi_nm,
            "intensity": item.intensity,
            "doubleDiffraction": item.is_dynamical_double_diffraction,
        }));
    }

    Ok(json!({
        "coupledBeams": pattern.coupled_beam_count,
        "directIntensity": direct_intensity,
        "beams": beams,
    }))
}

pub fn calculate(input: &[u8]) -> Result<Value, Box<dyn std::error::Error>> {
    let request = serde_json::from_slice::<Request>(input)?;
    let request = match request {
        Request::Saed(saed) => return calculate_saed(&saed),
        Request::Reflections(batch) => batch,
        Request::Factor {
            element,
            s,
            probe,
            wavelength,
        } => {
            let scattering = ScatteringModel::new(probe, [element.as_str()], wavelength)?;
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
    let effective_wavelength = request.wavelength.or(request.powder_wavelength);
    let scattering = ScatteringModel::new(
        request.probe,
        request.atoms.iter().map(|a| a.element.as_str()),
        effective_wavelength,
    )?;
    let blackman_prefactor = match (
        request.probe,
        request.powder_wavelength,
        request.thickness_nm,
    ) {
        (Probe::Electron, Some(wl), Some(t_nm)) if t_nm > 0.0 => {
            if !t_nm.is_finite() {
                return Err("Crystallite thickness must be finite.".into());
            }
            Some(PI * wl * (t_nm * 10.0) / geometry.volume_angstrom3)
        }
        (Probe::Electron, _, Some(t_nm)) if !t_nm.is_finite() || t_nm < 0.0 => {
            return Err("Crystallite thickness must be finite and non-negative.".into());
        }
        _ => None,
    };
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
                let attenuation = (-2. * PI.powi(2) * variance.max(0.)).exp();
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
            let tol = scale * 1e-12;
            let mut f2 = if values.intensity[i] <= tol * tol {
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
            if let Some(prefactor) = blackman_prefactor {
                if f2 > 0.0 {
                    let (factor, _) = blackman_two_beam_factor(prefactor * f2.sqrt())?;
                    f2 *= factor;
                }
            }
            strengths.push(f2 * correction.as_ref().map_or(1., |c| c.values[i]));
        }
    }
    Ok(json!(strengths))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn diamond_si_atoms() -> Vec<Value> {
        let basis = [[0.0, 0.0, 0.0], [0.25, 0.25, 0.25]];
        let shifts = [
            [0.0, 0.0, 0.0],
            [0.0, 0.5, 0.5],
            [0.5, 0.0, 0.5],
            [0.5, 0.5, 0.0],
        ];
        let mut atoms = Vec::new();
        for b in basis {
            for t in shifts {
                atoms.push(json!({
                    "element": "Si",
                    "frac": [
                        (b[0] + t[0]) % 1.0,
                        (b[1] + t[1]) % 1.0,
                        (b[2] + t[2]) % 1.0,
                    ],
                    "occupancy": 1.0,
                    "uIso": 0.005
                }));
            }
        }
        atoms
    }

    #[test]
    fn lobato_electron_factor_supports_rest_and_relativistic_scaling_past_6_inv_angstrom() {
        let rest = calculate(
            &serde_json::to_vec(&json!({
                "element": "Si",
                "s": 0.0,
                "probe": "electron"
            }))
            .unwrap(),
        )
        .unwrap()
        .as_f64()
        .unwrap();
        assert!((rest - 5.836).abs() < 1e-3);

        let rel_200kv = calculate(
            &serde_json::to_vec(&json!({
                "element": "Si",
                "s": 0.0,
                "probe": "electron",
                "wavelength": 0.025_079_34
            }))
            .unwrap(),
        )
        .unwrap()
        .as_f64()
        .unwrap();
        assert!((rel_200kv / rest - 1.391_390_2).abs() < 1e-4);

        let high_s = calculate(
            &serde_json::to_vec(&json!({
                "element": "Au",
                "s": 9.5,
                "probe": "electron"
            }))
            .unwrap(),
        )
        .unwrap()
        .as_f64()
        .unwrap();
        assert!(high_s.is_finite() && high_s > 0.0);
    }

    #[test]
    fn saed_and_blackman_powder_requests_work_with_caching() {
        let atoms = diamond_si_atoms();
        let centering = [[0.0, 0.5, 0.5], [0.5, 0.0, 0.5], [0.5, 0.5, 0.0]];
        let s2 = 0.5_f64.sqrt();
        let orient_110 = [[s2, s2, 0.0], [-s2, s2, 0.0], [0.0, 0.0, 1.0]];

        let dyn_res = calculate(
            &serde_json::to_vec(&json!({
                "cell": [5.4309, 5.4309, 5.4309, 90.0, 90.0, 90.0],
                "atoms": atoms,
                "centering_translations": centering,
                "wavelength": 0.025_079_34,
                "orientation": orient_110,
                "incident": [1.0, 0.0, 0.0],
                "foil_normal": [1.0, 0.0, 0.0],
                "g_max": 1.6,
                "s_max": 0.05,
                "thickness_nm": 45.0,
                "dynamical": true,
                "max_beams": 64
            }))
            .unwrap(),
        )
        .unwrap();
        let beams = dyn_res["beams"].as_array().unwrap();
        let spot_002 = beams
            .iter()
            .find(|b| b["hkl"] == json!([0, 0, 2]))
            .expect("002 excited via dynamical double diffraction on [110]");
        assert_eq!(spot_002["doubleDiffraction"], json!(true));
        assert!(spot_002["intensity"].as_f64().unwrap() > 1e-3);

        // Repeat with a new thickness to exercise the cached eigendecomposition path
        let dyn_thin = calculate(
            &serde_json::to_vec(&json!({
                "cell": [5.4309, 5.4309, 5.4309, 90.0, 90.0, 90.0],
                "atoms": atoms,
                "centering_translations": centering,
                "wavelength": 0.025_079_34,
                "orientation": orient_110,
                "incident": [1.0, 0.0, 0.0],
                "foil_normal": [1.0, 0.0, 0.0],
                "g_max": 1.6,
                "s_max": 0.05,
                "thickness_nm": 5.0,
                "dynamical": true,
                "max_beams": 64
            }))
            .unwrap(),
        )
        .unwrap();
        assert_eq!(dyn_thin["coupledBeams"], dyn_res["coupledBeams"]);

        // Blackman powder attenuation reduces strong low-index reflection relative to high-index
        let kin_powder = calculate(
            &serde_json::to_vec(&json!({
                "cell": [5.4309, 5.4309, 5.4309, 90.0, 90.0, 90.0],
                "atoms": atoms,
                "hkl": [[1, 1, 1], [3, 3, 3]],
                "detail": false,
                "powder_wavelength": 0.025_079_34,
                "thickness_nm": 0.0,
                "probe": "electron"
            }))
            .unwrap(),
        )
        .unwrap();
        let blk_powder = calculate(
            &serde_json::to_vec(&json!({
                "cell": [5.4309, 5.4309, 5.4309, 90.0, 90.0, 90.0],
                "atoms": atoms,
                "hkl": [[1, 1, 1], [3, 3, 3]],
                "detail": false,
                "powder_wavelength": 0.025_079_34,
                "thickness_nm": 40.0,
                "probe": "electron"
            }))
            .unwrap(),
        )
        .unwrap();
        let kin_ratio = kin_powder[0].as_f64().unwrap() / kin_powder[1].as_f64().unwrap();
        let blk_ratio = blk_powder[0].as_f64().unwrap() / blk_powder[1].as_f64().unwrap();
        assert!(blk_ratio < kin_ratio);
    }
}
