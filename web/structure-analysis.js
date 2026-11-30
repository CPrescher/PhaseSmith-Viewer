// Pure periodic geometry and kinematic powder diffraction. The full,
// symmetry-expanded unit cell is used, independently of display bounds.
import { inverse3, det3, matVec } from "./crystal-math.js";
import { formFactor, maxScatteringVector, structureFactors } from "./diffraction-engine.js";
export { formFactor, xrayFormFactor } from "./diffraction-engine.js";
import { pairName, normalizePair } from "./pair-presentation.js";

const positive = (h, k, l) => h > 0 || (h === 0 && (k > 0 || (k === 0 && l > 0)));
const MAX_CHECKS = 8_000_000;
const MAX_PAIRS = 500_000;

export function analysisCell(structure) {
  if (!structure?.atoms?.length) throw Error("Load a crystal structure first.");
  const inverse = inverse3(structure.basis);
  if (!Number.isFinite(det3(structure.basis))) throw Error("Invalid unit cell.");
  const atoms = structure.atoms.filter(a => (a.occupancy ?? 1) > 0).map(a => {
    if (!a.frac?.every(Number.isFinite) || a.frac.length !== 3)
      throw Error("Invalid atomic coordinates.");
    return { ...a, frac: a.frac.map(v => v - Math.floor(v)) };
  });
  if (!atoms.length) throw Error("No occupied sites in this structure.");
  return { atoms, inverse, basis: structure.basis };
}

function inRange(value, lo, hi, name) {
  if (!Number.isFinite(value) || value < lo || value > hi)
    throw Error(`${name} must be between ${lo} and ${hi}.`);
  return value;
}

/** Unordered geometric pairs per cell: i<j with every lattice translation,
 * i=j with one of ±t only. No minimum-image approximation or edge bias.
 * Occupied sites count once; partial occupancies are not statistical weights.
 * A group's full distance spread cannot exceed tolerance (no chaining).
 */
export function distanceDistribution(structure, { rMin = 0, rMax = 6, tolerance = 0.001, pair = "all" } = {}) {
  inRange(rMin, 0, 30, "Minimum distance (Å)");
  inRange(rMax, 0.1, 30, "Maximum distance (Å)");
  if (rMin >= rMax) throw Error("Maximum distance must exceed minimum distance.");
  inRange(tolerance, 0.00001, 0.1, "Distance tolerance (Å)");
  pair = normalizePair(pair);
  const { atoms, inverse, basis } = analysisCell(structure);
  if (atoms.length * (atoms.length + 1) / 2 > MAX_CHECKS)
    throw Error("Too many sites for distance analysis in the browser.");
  const bounds = inverse.map(row => Math.hypot(...row) * rMax);
  const pairs = [];
  let checks = 0;
  for (let i = 0; i < atoms.length; i++) {
    for (let j = i; j < atoms.length; j++) {
      const name = pairName(atoms[i].element, atoms[j].element);
      if (pair !== "all" && pair !== name) continue;
      const delta = atoms[j].frac.map((v, n) => v - atoms[i].frac[n]);
      const limits = bounds.map((v, n) => [Math.ceil(-delta[n] - v - 1e-10), Math.floor(-delta[n] + v + 1e-10)]);
      const candidates = limits.reduce((n, [lo, hi]) => n * Math.max(0, hi - lo + 1), 1);
      checks += candidates;
      if (checks > MAX_CHECKS) throw Error("Distance search is too large; reduce the maximum distance or choose an atom pair.");
      for (let x = limits[0][0]; x <= limits[0][1]; x++)
        for (let y = limits[1][0]; y <= limits[1][1]; y++)
          for (let z = limits[2][0]; z <= limits[2][1]; z++) {
            if (i === j && !positive(x, y, z)) continue;
            const d = Math.hypot(...matVec(basis, delta.map((v, n) => v + [x, y, z][n])));
            if (d <= 1e-8 || d < rMin - 1e-9 || d > rMax + 1e-9) continue;
            if (pairs.length >= MAX_PAIRS) throw Error("Too many distances; reduce the maximum distance or choose an atom pair.");
            pairs.push({ d, name });
          }
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const rows = [];
  for (const { d, name } of pairs) {
    let row = rows.at(-1);
    if (!row || d - row.min > tolerance + 1e-10) {
      row = { distance: 0, min: d, max: d, count: 0, pairs: {} };
      rows.push(row);
    }
    row.distance += d;
    row.max = d;
    row.count++;
    row.pairs[name] = (row.pairs[name] || 0) + 1;
  }
  rows.forEach(row => row.distance /= row.count);
  if (rows.length > 8000) throw Error("Too many distinct distances to plot; narrow the range, select an atom pair or increase the grouping tolerance.");
  return { rows, rMin, rMax, tolerance, count: pairs.length, partialOccupancy: atoms.some(a => (a.occupancy ?? 1) !== 1) };
}

/** Powder lines: sum |F(hkl)|² over all reciprocal vectors at each d.
 * Friedel mates contribute a factor of two; multiplicity is enumerated,
 * including accidental overlap, never inferred from a crystal system.
 * Conventional unpolarized powder LP = (1+cos²2θ)/(sin²θ cosθ).
 */
export function powderPattern(
  structure,
  { wavelength = 1.5406, twoThetaMin = 5, twoThetaMax = 90, probe = "xray", thickness = 0 } = {},
) {
  inRange(wavelength, 0.005, 10, "Wavelength (Å)");
  inRange(twoThetaMin, 0.01, 170, "Minimum 2θ (°)");
  inRange(twoThetaMax, 0.05, 170, "Maximum 2θ (°)");
  if (twoThetaMin >= twoThetaMax) throw Error("Maximum 2θ must exceed minimum 2θ.");
  const thicknessNm = probe === "electron" && thickness !== undefined ? inRange(Number(thickness), 0, 500, "Thickness (nm)") : 0;
  const { atoms, basis, inverse } = analysisCell(structure);

  const qMax = (2 * Math.sin((twoThetaMax * Math.PI) / 360)) / wavelength;
  if (probe === "xray" && qMax / 2 > maxScatteringVector) {
    throw Error("PhaseSmith X-ray form factors require sin(θ)/λ ≤ 6 Å⁻¹. Reduce maximum 2θ or increase wavelength.");
  }
  const qMin = (2 * Math.sin((twoThetaMin * Math.PI) / 360)) / wavelength;
  const limits = [0, 1, 2].map((i) => Math.floor(Math.hypot(...basis.map((row) => row[i])) * qMax + 1e-9));
  if (limits.reduce((n, v) => n * (2 * v + 1), 1) > MAX_CHECKS)
    throw Error("Too many reflections; reduce maximum 2θ or increase the wavelength.");
  const lines = [];
  let checks = 0;
  const batch = [];
  function flush() {
    if (!batch.length) return;
    const intensities = structureFactors(
      { atoms, basis },
      batch.map((line) => line.hkl),
      { powder_wavelength: wavelength, probe, ...(thicknessNm > 0 ? { thickness_nm: thicknessNm } : {}) },
    );
    batch.forEach((line, i) => {
      if (!intensities[i]) return;
      if (lines.length >= 100_000) throw Error("Too many powder lines; reduce maximum 2θ or increase the wavelength.");
      lines.push({ ...line, intensity: 2 * intensities[i] });
    });
    batch.length = 0;
  }
  for (let h = 0; h <= limits[0]; h++)
    for (let k = -limits[1]; k <= limits[1]; k++)
      for (let l = -limits[2]; l <= limits[2]; l++) {
        if (!positive(h, k, l)) continue;
        const q = Math.hypot(...[0, 1, 2].map(i => inverse[0][i] * h + inverse[1][i] * k + inverse[2][i] * l));
        if (q < qMin - 1e-10 || q > qMax + 1e-10) continue;
        checks += atoms.length;
        if (checks > MAX_CHECKS) throw Error("Structure-factor calculation is too large; reduce maximum 2θ or increase the wavelength.");
        const theta = Math.asin(Math.min(1, wavelength * q / 2));
        batch.push({ twoTheta: theta * 360 / Math.PI, d: 1 / q, hkl: [h, k, l] });
        if (batch.length >= 4096) flush();
      }
  flush();
  lines.sort((a, b) => a.twoTheta - b.twoTheta);
  const rows = [];
  for (const line of lines) {
    let row = rows.at(-1);
    if (!row || line.twoTheta - row.twoTheta > 1e-5) {
      row = { twoTheta: line.twoTheta, d: line.d, intensity: 0, multiplicity: 0, hkls: [] };
      rows.push(row);
    }
    row.intensity += line.intensity;
    row.multiplicity += 2;
    row.hkls.push(line.hkl);
  }
  const max = rows.reduce((m, row) => Math.max(m, row.intensity), 0);
  if (rows.length > 8000) throw Error("Too many powder lines to plot; narrow the 2θ range.");
  rows.forEach(row => row.intensity = 100 * row.intensity / max);
  return { rows, wavelength, twoThetaMin, twoThetaMax, probe, thickness: thicknessNm };
}

/** Thompson–Cox–Hastings pseudo-Voigt FWHM (deg 2θ) and mixing parameter η. */
export function tchParameters(twoThetaDeg, { u = 0.01, v = -0.005, w = 0.015, x = 0.02, y = 0.02 } = {}) {
  const theta = (twoThetaDeg * Math.PI) / 360;
  const tanT = Math.tan(theta);
  const cosT = Math.max(Math.cos(theta), 1e-6);
  const gammaG = Math.sqrt(Math.max(0, u * tanT * tanT + v * tanT + w));
  const gammaL = Math.max(0, x * tanT + y / cosT);
  const g2 = gammaG * gammaG, g3 = g2 * gammaG, g4 = g2 * g2, g5 = g4 * gammaG;
  const l2 = gammaL * gammaL, l3 = l2 * gammaL, l4 = l2 * l2, l5 = l4 * gammaL;
  const sum5 = g5 + 2.69269 * g4 * gammaL + 2.42843 * g3 * l2 + 4.47163 * g2 * l3 + 0.07842 * gammaG * l4 + l5;
  const fwhm = sum5 > 0 ? sum5 ** 0.2 : 0;
  const r = fwhm > 0 ? gammaL / fwhm : 0;
  const eta = Math.max(0, Math.min(1, 1.36603 * r - 0.47719 * r * r + 0.11116 * r * r * r));
  return { gammaG, gammaL, fwhm, eta };
}

function defaultProfilePoints(min, max, spec) {
  let width = typeof spec === "number" ? spec : 0.1;
  if (spec && typeof spec === "object" && spec.model === "tch") {
    const a = tchParameters(Math.max(0.1, min), spec).fwhm;
    const b = tchParameters(Math.max(0.1, (min + max) / 2), spec).fwhm;
    width = Math.max(0.0005, Math.min(a || 0.1, b || 0.1));
  }
  return Math.min(12000, Math.max(1600, Math.ceil(((max - min) / Math.max(width, 0.0005)) * 8) + 1));
}

function samplePowderProfile(rows, min, max, profileSpec, points) {
  const y = new Float64Array(points);
  const step = (max - min) / (points - 1);
  if (profileSpec && typeof profileSpec === "object" && profileSpec.model === "tch") {
    const { u = 0, v = 0, w = 0, x = 0, y: ly = 0 } = profileSpec;
    if (![u, v, w, x, ly].every(Number.isFinite)) throw Error("Enter finite TCH profile parameters.");
    if (w < 0 || x < 0 || ly < 0) throw Error("TCH parameters W, X, and Y must be non-negative.");
    const gNorm = 2 * Math.sqrt(Math.LN2 / Math.PI);
    const lNorm = 2 / Math.PI;
    for (const row of rows) {
      const { fwhm, eta } = tchParameters(row.twoTheta, profileSpec);
      const wEff = Math.max(fwhm, 0.0005);
      const invW = 1 / wEff;
      const invW2 = invW * invW;
      const cG = (1 - eta) * gNorm * invW;
      const cL = eta * lNorm * invW;
      const kG = 4 * Math.LN2 * invW2;
      const kL = 4 * invW2;
      const half = eta > 0.02 ? Math.min(15, 14 * wEff) : 3 * wEff;
      const lo = Math.max(0, Math.ceil((row.twoTheta - half - min) / step));
      const hi = Math.min(points - 1, Math.floor((row.twoTheta + half - min) / step));
      for (let i = lo; i <= hi; i++) {
        const dx = min + i * step - row.twoTheta;
        const dx2 = dx * dx;
        y[i] += row.intensity * (cG * Math.exp(-kG * dx2) + cL / (1 + kL * dx2));
      }
    }
    return { y, step };
  }
  const fwhm = profileSpec;
  inRange(fwhm, 0.0005, 2, "Peak width (° 2θ)");
  const sigma = fwhm / Math.sqrt(8 * Math.log(2));
  for (const row of rows) {
    const lo = Math.max(0, Math.ceil((row.twoTheta - 5 * sigma - min) / step));
    const hi = Math.min(points - 1, Math.floor((row.twoTheta + 5 * sigma - min) / step));
    for (let i = lo; i <= hi; i++) y[i] += row.intensity * Math.exp(-0.5 * ((min + i * step - row.twoTheta) / sigma) ** 2);
  }
  return { y, step };
}

/** Unnormalized profile peak over [min, max] for consistent zoom scaling. */
export function powderProfilePeak(rows, min, max, profileSpec, points = defaultProfilePoints(min, max, profileSpec)) {
  if (!rows?.length || !(max > min)) return 1;
  const { y } = samplePowderProfile(rows, min, max, profileSpec, points);
  return y.reduce((a, b) => Math.max(a, b), 0) || 1;
}

/** Powder profile visualization (constant-FWHM Gaussian or TCH pseudo-Voigt);
 * integrated line intensity is conserved before scaling the displayed maximum to 100. */
export function powderProfile(
  rows,
  min,
  max,
  profileSpec,
  points = defaultProfilePoints(min, max, profileSpec),
  normalizeTo = null,
) {
  const { y, step } = samplePowderProfile(rows, min, max, profileSpec, points);
  const peak = (normalizeTo > 0 ? normalizeTo : y.reduce((a, b) => Math.max(a, b), 0)) || 1;
  return Array.from(y, (v, i) => [min + i * step, 100 * v / peak]);
}
