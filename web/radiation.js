// Shared diffraction radiation state for the Diffraction workspace (Powder,
// Reflection, Detector). Pure state store with no DOM dependencies.

export const RADIATION_LIMITS = Object.freeze({ min: 0.005, max: 10 }); // Å

export const RADIATION_PROBES = Object.freeze(["xray", "neutron", "electron"]);

export const RADIATION_PROBE_LABELS = Object.freeze({
  xray: "X-ray",
  neutron: "Neutron",
  electron: "Electron",
});

export const RADIATION_PRESETS_BY_PROBE = Object.freeze({
  xray: Object.freeze([
    Object.freeze({ id: "cu-ka1", label: "Cu Kα₁", wavelength: 1.540598 }),
    Object.freeze({ id: "mo-ka1", label: "Mo Kα₁", wavelength: 0.709300 }),
    Object.freeze({ id: "mo-ka", label: "Mo Kα", wavelength: 0.71073 }),
    Object.freeze({ id: "ag-ka1", label: "Ag Kα₁", wavelength: 0.559421 }),
    Object.freeze({ id: "ag-ka", label: "Ag Kα", wavelength: 0.56087 }),
  ]),
  neutron: Object.freeze([
    Object.freeze({ id: "n-thermal", label: "Thermal", wavelength: 1.798 }),
    Object.freeze({ id: "n-154", label: "Reactor 1.54", wavelength: 1.540 }),
    Object.freeze({ id: "n-240", label: "Cold 2.40", wavelength: 2.400 }),
  ]),
  electron: Object.freeze([
    Object.freeze({ id: "e-200kv", label: "200 kV", wavelength: 0.02507934 }),
    Object.freeze({ id: "e-300kv", label: "300 kV", wavelength: 0.01968749 }),
    Object.freeze({ id: "e-100kv", label: "100 kV", wavelength: 0.03701437 }),
    Object.freeze({ id: "e-80kv", label: "80 kV", wavelength: 0.04175716 }),
  ]),
});

export const RADIATION_PRESETS = RADIATION_PRESETS_BY_PROBE.xray;

const PRESET_TOLERANCE = 5e-5; // Å (matches 4–5 decimal displays)
const DEFAULT_PROBE = "xray";
const DEFAULT_WAVELENGTH = RADIATION_PRESETS_BY_PROBE.xray[0].wavelength;

export function presetsForProbe(probe = DEFAULT_PROBE) {
  return RADIATION_PRESETS_BY_PROBE[probe] ?? RADIATION_PRESETS_BY_PROBE.xray;
}

export function normalizeProbe(probe) {
  return RADIATION_PROBES.includes(probe) ? probe : DEFAULT_PROBE;
}

/** Photon energy in keV for an X-ray wavelength in Å (hc = 12.398420 keV·Å). */
export const keV = (lambda) => 12.398420 / lambda;

/** Neutron kinetic energy in meV for a wavelength in Å (h² / 2mₙ = 81.80421 meV·Å²). */
export const neutronMeV = (lambda) => 81.80421 / (lambda * lambda);

/** Relativistic electron accelerating voltage in kV for a wavelength in Å (CODATA 2022). */
export const electronKV = (lambda) => {
  const pc = 12.398419843320026 / lambda;
  const mc2 = 510.99895069;
  return (pc * pc) / (Math.hypot(pc, mc2) + mc2);
};

/** Format probe-appropriate energy/voltage readout for a wavelength in Å. */
export function formatRadiationEnergy(probe, lambda) {
  if (!(Number.isFinite(lambda) && lambda > 0)) return "";
  if (probe === "neutron") return `${neutronMeV(lambda).toFixed(1)} meV`;
  if (probe === "electron") {
    const kv = electronKV(lambda);
    return kv >= 1000 ? `${(kv / 1000).toFixed(2)} MV` : `${kv.toFixed(0)} kV`;
  }
  return `${keV(lambda).toFixed(2)} keV`;
}

/** Amplitude unit string for a diffraction probe ("e", "fm", or "Å"). */
export function probeAmplitudeUnit(probe) {
  if (probe === "neutron") return "fm";
  if (probe === "electron") return "Å";
  return "e";
}

/** Return the matching preset ID for `wavelength` under `probe`, or "custom". */
export function matchRadiationPreset(wavelength, probe = DEFAULT_PROBE) {
  if (!Number.isFinite(wavelength)) return "custom";
  const presets = presetsForProbe(probe);
  const tol = probe === "electron" ? 5e-6 : PRESET_TOLERANCE;
  for (const preset of presets) {
    if (Math.abs(wavelength - preset.wavelength) < tol) return preset.id;
  }
  return "custom";
}

export function validateWavelength(wavelength) {
  const value = Number(wavelength);
  if (!Number.isFinite(value) || value < RADIATION_LIMITS.min || value > RADIATION_LIMITS.max) {
    throw Error(
      `Wavelength must be between ${RADIATION_LIMITS.min} and ${RADIATION_LIMITS.max} Å.`,
    );
  }
  return value;
}

function sameLock(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.name === b.name;
}

/**
 * Shared radiation store.
 *
 * State shape: `{ probe, preset, wavelength, lockedBy: null | { kind: "poni", name } }`.
 * Emits to subscribers only when state actually changes; never recomputes
 * diffraction data itself.
 */
export function createRadiation(
  initial = { probe: DEFAULT_PROBE, preset: "cu-ka1", wavelength: DEFAULT_WAVELENGTH },
) {
  let probe = DEFAULT_PROBE;
  let wavelength = DEFAULT_WAVELENGTH;
  let preset = "cu-ka1";
  let lockedBy = null;
  const listeners = new Set();

  function resolveInitial(input) {
    if (!input || typeof input !== "object") {
      return { probe: DEFAULT_PROBE, preset: "cu-ka1", wavelength: DEFAULT_WAVELENGTH };
    }
    const nextProbe = normalizeProbe(input.probe);
    const presets = presetsForProbe(nextProbe);
    if (input.wavelength != null) {
      const value = Number(input.wavelength);
      if (Number.isFinite(value) && value >= RADIATION_LIMITS.min && value <= RADIATION_LIMITS.max) {
        return {
          probe: nextProbe,
          preset: matchRadiationPreset(value, nextProbe),
          wavelength: value,
        };
      }
    }
    if (typeof input.preset === "string") {
      const entry = presets.find((p) => p.id === input.preset);
      if (entry) return { probe: nextProbe, preset: entry.id, wavelength: entry.wavelength };
    }
    return { probe: nextProbe, preset: presets[0].id, wavelength: presets[0].wavelength };
  }

  ({ probe, preset, wavelength } = resolveInitial(initial));

  const snapshot = () =>
    Object.freeze({
      probe,
      preset,
      wavelength,
      lockedBy: lockedBy ? Object.freeze({ ...lockedBy }) : null,
    });

  function emit() {
    const current = snapshot();
    for (const fn of [...listeners]) fn(current);
  }

  function set(patch, { force = false } = {}) {
    if (!patch || typeof patch !== "object") return false;
    if (lockedBy && !force) return false;
    let nextProbe = probe;
    let nextWavelength = wavelength;
    let nextPreset = preset;
    if (patch.probe !== undefined) {
      if (!RADIATION_PROBES.includes(patch.probe)) {
        throw Error(`Unknown radiation probe: ${patch.probe}`);
      }
      nextProbe = patch.probe;
      if (nextProbe !== probe && patch.wavelength === undefined && patch.preset === undefined) {
        const first = presetsForProbe(nextProbe)[0];
        nextPreset = first.id;
        nextWavelength = first.wavelength;
      }
    }
    const presets = presetsForProbe(nextProbe);
    if (patch.wavelength !== undefined) {
      nextWavelength = validateWavelength(patch.wavelength);
      nextPreset = matchRadiationPreset(nextWavelength, nextProbe);
    } else if (patch.preset !== undefined) {
      if (patch.preset === "custom") {
        nextPreset = "custom";
      } else {
        const entry = presets.find((p) => p.id === patch.preset);
        if (!entry) throw Error(`Unknown radiation preset: ${patch.preset}`);
        nextPreset = entry.id;
        nextWavelength = entry.wavelength;
      }
    }
    if (
      nextProbe === probe &&
      Math.abs(nextWavelength - wavelength) < 1e-12 &&
      nextPreset === preset
    ) {
      return false;
    }
    probe = nextProbe;
    wavelength = nextWavelength;
    preset = nextPreset;
    emit();
    return true;
  }

  function lock(info, nextWavelength) {
    const nextLock =
      info && typeof info === "object"
        ? { kind: String(info.kind || "poni"), name: String(info.name || "") }
        : { kind: "poni", name: "" };
    let changed = !sameLock(lockedBy, nextLock);
    if (nextWavelength !== undefined && nextWavelength !== null) {
      const valid = validateWavelength(nextWavelength);
      const matched = matchRadiationPreset(valid, probe);
      if (Math.abs(valid - wavelength) >= 1e-12 || matched !== preset) {
        wavelength = valid;
        preset = matched;
        changed = true;
      }
    }
    lockedBy = nextLock;
    if (changed) emit();
    return changed;
  }

  function unlock() {
    if (!lockedBy) return false;
    lockedBy = null;
    emit();
    return true;
  }

  function subscribe(fn) {
    if (typeof fn !== "function") throw TypeError("Radiation subscriber must be a function.");
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function exportState() {
    return { probe, preset, wavelength };
  }

  function restoreState(raw) {
    const next = resolveInitial(raw);
    const changed =
      next.probe !== probe ||
      Math.abs(next.wavelength - wavelength) >= 1e-12 ||
      next.preset !== preset ||
      lockedBy !== null;
    probe = next.probe;
    wavelength = next.wavelength;
    preset = next.preset;
    lockedBy = null;
    if (changed) emit();
    return changed;
  }

  return {
    get state() {
      return snapshot();
    },
    get probe() {
      return probe;
    },
    get wavelength() {
      return wavelength;
    },
    get preset() {
      return preset;
    },
    get lockedBy() {
      return lockedBy ? { ...lockedBy } : null;
    },
    get locked() {
      return lockedBy !== null;
    },
    set,
    lock,
    unlock,
    subscribe,
    exportState,
    restoreState,
  };
}
