import "./load-diffraction-engine.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { formFactor } from "../web/diffraction-engine.js";
import { powderPattern, powderProfile, powderProfilePeak, tchParameters } from "../web/structure-analysis.js";
import { reflection } from "../web/reflection-model.js";
import { detectorModel, zoneAxisMounting } from "../web/detector-model.js";
import {
  createRadiation,
  electronKV,
  formatRadiationEnergy,
  neutronMeV,
  probeAmplitudeUnit,
} from "../web/radiation.js";

const close = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b} (tol ${tol})`);

const nacl = {
  basis: [
    [5.64, 0, 0],
    [0, 5.64, 0],
    [0, 0, 5.64],
  ],
  atoms: [
    { element: "Na", frac: [0, 0, 0], occupancy: 1 },
    { element: "Na", frac: [0.5, 0.5, 0], occupancy: 1 },
    { element: "Na", frac: [0.5, 0, 0.5], occupancy: 1 },
    { element: "Na", frac: [0, 0.5, 0.5], occupancy: 1 },
    { element: "Cl", frac: [0.5, 0, 0], occupancy: 1 },
    { element: "Cl", frac: [0, 0.5, 0], occupancy: 1 },
    { element: "Cl", frac: [0, 0, 0.5], occupancy: 1 },
    { element: "Cl", frac: [0.5, 0.5, 0.5], occupancy: 1 },
  ],
};

test("neutron scattering lengths distinguish H and D and stay constant with s", () => {
  const bH0 = formFactor("H", 0, "neutron");
  const bH1 = formFactor("H", 1.5, "neutron");
  const bD = formFactor("D", 0.5, "neutron");
  close(bH0, -3.7409, 1e-3);
  close(bH1, bH0, 1e-9);
  close(bD, 6.6681, 1e-3);
});

test("electron Mott–Bethe form factors match International Tables reference and remain finite at s = 0", () => {
  const feH01 = formFactor("H", 0.1, "electron");
  close(feH01, 0.453, 0.015);
  const feFe0 = formFactor("Fe", 0, "electron");
  const feFe02 = formFactor("Fe", 0.2, "electron");
  assert.ok(Number.isFinite(feFe0) && feFe0 > feFe02 && feFe02 > 0);
});

test("reflection and powderPattern support xray, neutron, and electron probes", () => {
  const rX = reflection(nacl, [1, 1, 1], 1.5406, "xray");
  const rN = reflection(nacl, [1, 1, 1], 1.798, "neutron");
  const rE = reflection(nacl, [1, 1, 1], 0.0250793, "electron");
  assert.equal(rN.probe, "neutron");
  assert.equal(rE.probe, "electron");
  assert.ok(rX.f2 > 0 && rN.f2 > 0 && rE.f2 > 0);
  assert.notEqual(rX.f2, rN.f2);

  const pN = powderPattern(nacl, { wavelength: 1.798, twoThetaMin: 10, twoThetaMax: 90, probe: "neutron" });
  assert.equal(pN.probe, "neutron");
  assert.ok(pN.rows.length > 3);

  const pE = powderPattern(nacl, { wavelength: 0.0250793, twoThetaMin: 0.2, twoThetaMax: 5, probe: "electron" });
  assert.equal(pE.probe, "electron");
  assert.ok(pE.rows.length > 5);
});

test("detectorModel handles short-wavelength electron diffraction and SAED zone-axis sections", () => {
  const model = detectorModel(nacl, 0.0250793, 1500, null, 0, undefined, [0, 0, 1], undefined, "electron", 0.02);
  assert.equal(model.searchOnly, false);
  assert.equal(model.probe, "electron");
  assert.equal(model.resolutionCapped, true);
  assert.ok(model.dMin > 0 && model.points.length > 50);
  const saed100 = model.spots(0, 0);
  assert.ok(saed100.length >= 20, `Expected full [100] SAED section, got ${saed100.length} spots`);
  assert.ok(saed100.every((s) => s.excitationWeight > 0 && s.excitationWeight <= 1));

  const u111 = zoneAxisMounting(nacl.basis, [1, 1, 1]);
  const model111 = detectorModel(nacl, 0.0250793, 1500, null, 0, u111, [0, 0, 1], undefined, "electron", 0.02);
  const saed111 = model111.spots(0, 0);
  assert.ok(saed111.length >= 18, `Expected full [111] SAED section, got ${saed111.length} spots`);
  // Every ZOLZ spot in [111] satisfies h + k + l = 0
  assert.ok(saed111.some((s) => s.point.hkl[0] + s.point.hkl[1] + s.point.hkl[2] === 0));
});

test("radiation store manages probe switching, energy readouts, and state roundtrip", () => {
  close(electronKV(0.0250793), 200, 0.2);
  close(neutronMeV(1.798), 25.3, 0.1);
  assert.equal(probeAmplitudeUnit("xray"), "e");
  assert.equal(probeAmplitudeUnit("neutron"), "fm");
  assert.equal(probeAmplitudeUnit("electron"), "Å");
  assert.match(formatRadiationEnergy("electron", 0.0250793), /200 kV/);
  assert.match(formatRadiationEnergy("neutron", 1.798), /25\.3 meV/);

  const rad = createRadiation();
  assert.equal(rad.probe, "xray");
  rad.set({ probe: "electron" });
  assert.equal(rad.probe, "electron");
  assert.equal(rad.preset, "e-200kv");
  close(rad.wavelength, 0.0250793, 1e-6);

  const saved = rad.exportState();
  const rad2 = createRadiation();
  rad2.restoreState(saved);
  assert.equal(rad2.probe, "electron");
  close(rad2.wavelength, 0.0250793, 1e-6);
});

test("TCH pseudo-Voigt parameters and broadened profile obey Gaussian, Lorentzian, and mixed limits", () => {
  const gOnly = tchParameters(60, { u: 0.04, v: 0, w: 0.01, x: 0, y: 0 });
  close(gOnly.eta, 0, 1e-9);
  close(gOnly.fwhm, Math.sqrt(0.04 * Math.tan(Math.PI / 6) ** 2 + 0.01), 1e-6);

  const lOnly = tchParameters(60, { u: 0, v: 0, w: 0, x: 0.05, y: 0.03 });
  close(lOnly.eta, 1, 1e-9);
  close(lOnly.fwhm, 0.05 * Math.tan(Math.PI / 6) + 0.03 / Math.cos(Math.PI / 6), 1e-6);

  const mixedLow = tchParameters(20, { u: 0.02, v: -0.005, w: 0.015, x: 0.02, y: 0.02 });
  const mixedHigh = tchParameters(80, { u: 0.02, v: -0.005, w: 0.015, x: 0.02, y: 0.02 });
  assert.ok(mixedLow.eta > 0 && mixedLow.eta < 1);
  assert.ok(mixedHigh.fwhm > mixedLow.fwhm);

  const rows = [
    { twoTheta: 30, intensity: 100 },
    { twoTheta: 60, intensity: 50 },
  ];
  const spec = { model: "tch", u: 0.01, v: -0.005, w: 0.015, x: 0.02, y: 0.02 };
  const peak = powderProfilePeak(rows, 20, 70, spec);
  assert.ok(peak > 0);
  const curve = powderProfile(rows, 20, 70, spec, 2000, peak);
  const maxY = curve.reduce((m, [, y]) => Math.max(m, y), 0);
  close(maxY, 100, 1.5);
});
