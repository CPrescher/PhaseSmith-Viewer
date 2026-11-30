// Share the module compiled by the CIF importer. Each execution context uses
// its own instance and buffers, including cancellable powder-plot workers.
export let diffractionModule;
let wasm;
export function setDiffractionModule(module) {
  diffractionModule = module;
  wasm = null;
}

function calculate(request) {
  if (!diffractionModule) throw Error("Load a crystal structure first.");
  wasm ??= new WebAssembly.Instance(diffractionModule).exports;
  const input = new TextEncoder().encode(JSON.stringify(request));
  const pointer = wasm.input_buffer(input.length);
  new Uint8Array(wasm.memory.buffer, pointer, input.length).set(input);
  const length = wasm.xray_reflections();
  const result = JSON.parse(
    new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output_buffer(), length)),
  );
  if (result.error) throw Error(result.error);
  return result;
}

function cellParametersFromBasis(basis) {
  const axes = basis[0].map((_, i) => basis.map((row) => row[i]));
  const lengths = axes.map((v) => Math.hypot(...v));
  const angle = (a, b) => {
    const cosine = axes[a].reduce((sum, x, i) => sum + x * axes[b][i], 0) / (lengths[a] * lengths[b]);
    return (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
  };
  return [...lengths, angle(1, 2), angle(2, 0), angle(0, 1)];
}

export function centeringTranslationsFromSymmetry(symmetryOperations) {
  if (!Array.isArray(symmetryOperations)) return [];
  const translations = [];
  for (const op of symmetryOperations) {
    const rot = op?.rotation;
    const tr = op?.translation;
    if (!Array.isArray(rot) || !Array.isArray(tr) || tr.length !== 3) continue;
    const isIdentity =
      rot.length === 3 &&
      rot.every((row, r) => Array.isArray(row) && row.length === 3 && row.every((v, c) => v === (r === c ? 1 : 0)));
    if (!isIdentity) continue;
    const wrapped = tr.map((v) => ((Number(v) % 1) + 1) % 1);
    if (!wrapped.every(Number.isFinite)) continue;
    if (wrapped.every((v) => v < 1e-7 || 1 - v < 1e-7)) continue;
    if (!translations.some((prev) => prev.every((v, i) => Math.abs(v - wrapped[i]) < 1e-7))) {
      translations.push(wrapped);
    }
  }
  return translations;
}

export const maxScatteringVector = 6; // PhaseSmith Waasmaier–Kirfel range for X-ray sin(θ)/λ.
export const formFactor = (element, s, probe = "xray", wavelength = undefined) =>
  calculate({ element, s, probe, ...(wavelength != null ? { wavelength } : {}) });
export const xrayFormFactor = (element, s) => calculate({ element, s, probe: "xray" });

export function structureFactors({ basis, atoms }, hkl, options = {}) {
  return calculate({
    cell: cellParametersFromBasis(basis),
    atoms: atoms.map(({ frac, element, occupancy = 1, uStar, uIso }) => ({
      frac,
      element,
      occupancy,
      uStar,
      uIso,
    })),
    hkl,
    detail: false,
    ...options,
  });
}

export function electronSaed({ basis, atoms, symmetryOperations }, params) {
  return calculate({
    cell: cellParametersFromBasis(basis),
    atoms: atoms.map(({ frac, element, occupancy = 1, uStar, uIso }) => ({
      frac,
      element,
      occupancy,
      uStar,
      uIso,
    })),
    centering_translations: centeringTranslationsFromSymmetry(symmetryOperations),
    ...params,
  });
}
