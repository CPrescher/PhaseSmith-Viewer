// Share the module compiled by the CIF importer. Each execution context uses
// its own instance and buffers, including cancellable powder-plot workers.
import { matMul } from "./crystal-math.js";
import { cartesianFrame } from "./detector-orientation.js";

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

const wrapUnit = (x) => {
  const w = ((Number(x) % 1) + 1) % 1;
  return w < 1e-7 || 1 - w < 1e-7 ? 0 : w;
};
const periodicClose = (a, b, tol = 1e-6) => {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d) < tol;
};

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
    if (!tr.every((v) => Number.isFinite(Number(v)))) continue;
    const wrapped = tr.map(wrapUnit);
    if (wrapped.every((v) => v === 0)) continue;
    if (!translations.some((prev) => prev.every((v, i) => periodicClose(v, wrapped[i])))) {
      translations.push(wrapped);
    }
  }
  return translations;
}

function inferCenteringTranslationsFromAtoms(atoms) {
  if (!Array.isArray(atoms) || atoms.length < 2 || atoms.length > 512) return [];
  const byKey = new Map();
  for (const atom of atoms) {
    const occ = Number(atom.occupancy ?? 1).toFixed(4);
    const uIso = Number(atom.uIso ?? 0).toFixed(4);
    const key = `${atom.element}|${occ}|${uIso}`;
    let group = byKey.get(key);
    if (!group) {
      group = [];
      byKey.set(key, group);
    }
    group.push(atom);
  }
  let smallest = null;
  for (const group of byKey.values()) {
    if (!smallest || group.length < smallest.length) smallest = group;
  }
  if (!smallest || smallest.length < 2) return [];
  const ref = smallest[0].frac.map(wrapUnit);
  const translations = [];
  for (let j = 1; j < smallest.length; j++) {
    const shift = smallest[j].frac.map((v, i) => wrapUnit(wrapUnit(v) - ref[i]));
    if (shift.every((v) => v === 0)) continue;
    if (translations.some((prev) => prev.every((v, i) => periodicClose(v, shift[i], 1e-4)))) continue;
    const invariant = [...byKey.values()].every((group) =>
      group.every((a) => {
        const target = a.frac.map((v, i) => wrapUnit(wrapUnit(v) + shift[i]));
        return group.some(
          (b) =>
            b.frac.every((bv, i) => periodicClose(wrapUnit(bv), target[i], 1e-4)) &&
            (!a.uStar && !b.uStar
              ? true
              : Array.isArray(a.uStar) &&
                Array.isArray(b.uStar) &&
                a.uStar.every((u, k) => Math.abs(u - b.uStar[k]) <= 1e-5)),
        );
      }),
    );
    if (invariant) translations.push(shift);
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
  const fromSym = centeringTranslationsFromSymmetry(symmetryOperations);
  const centering_translations = fromSym.length ? fromSym : inferCenteringTranslationsFromAtoms(atoms);
  const orientation = params.orientation
    ? matMul(params.orientation, cartesianFrame(basis))
    : params.orientation;
  return calculate({
    cell: cellParametersFromBasis(basis),
    atoms: atoms.map(({ frac, element, occupancy = 1, uStar, uIso }) => ({
      frac,
      element,
      occupancy,
      uStar,
      uIso,
    })),
    centering_translations,
    ...params,
    orientation,
  });
}
