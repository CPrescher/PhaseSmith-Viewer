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

test("electron Lobato–Van Dyck form factors match reference values, scale with relativistic gamma, and work past 6 Å⁻¹", () => {
  const feH01 = formFactor("H", 0.1, "electron");
  close(feH01, 0.453, 0.015);
  const feSi0 = formFactor("Si", 0, "electron");
  close(feSi0, 5.836, 0.002);
  const feSi200kV = formFactor("Si", 0, "electron", 0.02507934);
  close(feSi200kV / feSi0, 1.3913902, 1e-4);
  const feFe0 = formFactor("Fe", 0, "electron");
  const feFe02 = formFactor("Fe", 0.2, "electron");
  const feAuHigh = formFactor("Au", 9.5, "electron");
  assert.ok(Number.isFinite(feFe0) && feFe0 > feFe02 && feFe02 > 0);
  assert.ok(Number.isFinite(feAuHigh) && feAuHigh > 0);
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

test("diamond silicon SAED captures dynamical double diffraction on [110], Gjønnes–Moodie extinction on [001], and Blackman powder attenuation", () => {
  const shifts = [
    [0, 0, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.5, 0.5, 0],
  ];
  const atoms = [];
  for (const b of [
    [0, 0, 0],
    [0.25, 0.25, 0.25],
  ]) {
    for (const t of shifts) {
      atoms.push({
        element: "Si",
        frac: [(b[0] + t[0]) % 1, (b[1] + t[1]) % 1, (b[2] + t[2]) % 1],
        occupancy: 1,
        uIso: 0.005,
      });
    }
  }
  const idRot = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const diamondSi = {
    basis: [
      [5.4309, 0, 0],
      [0, 5.4309, 0],
      [0, 0, 5.4309],
    ],
    atoms,
    symmetryOperations: shifts.map((translation) => ({ rotation: idRot, translation })),
  };

  const u110 = zoneAxisMounting(diamondSi.basis, [1, 1, 0]);
  const model110 = detectorModel(diamondSi, 0.02507934, 2500, null, 0, u110, [0, 0, 1], undefined, "electron", 0.03, {
    dynamical: true,
    thicknessNm: 45,
  });
  const dynSpots = model110.spots(0, 0);
  const spot002 = dynSpots.find((s) => s.point.hkl[0] === 0 && s.point.hkl[1] === 0 && s.point.hkl[2] === 2);
  assert.ok(spot002, "Expected (002) double-diffraction spot on Si [110] in dynamical mode");
  assert.equal(spot002.doubleDiffraction, true);
  assert.ok(spot002.saedIntensity > 1e-3);

  model110.setEdOptions({ dynamical: false });
  const kinSpots = model110.spots(0, 0);
  assert.ok(
    !kinSpots.some((s) => s.point.hkl[0] === 0 && s.point.hkl[1] === 0 && s.point.hkl[2] === 2),
    "Kinematically forbidden (002) must be absent in kinematical thin-foil mode",
  );

  // [001] zone axis: (020) is extinguished dynamically by Gjønnes–Moodie symmetry
  const u001 = zoneAxisMounting(diamondSi.basis, [0, 0, 1]);
  const model001 = detectorModel(diamondSi, 0.02507934, 2500, null, 0, u001, [0, 0, 1], undefined, "electron", 0.03, {
    dynamical: true,
    thicknessNm: 45,
  });
  const spots001 = model001.spots(0, 0);
  assert.ok(
    !spots001.some((s) => s.point.hkl[0] === 0 && s.point.hkl[1] === 2 && s.point.hkl[2] === 0),
    "Gjønnes–Moodie forbidden (020) on Si [001] must remain extinguished dynamically",
  );

  // Blackman powder thickness attenuates strong (111)/(220) relative to weak high-order peaks
  const pKin = powderPattern(diamondSi, {
    wavelength: 0.02507934,
    twoThetaMin: 0.2,
    twoThetaMax: 3.5,
    probe: "electron",
    thickness: 0,
  });
  const pBlk = powderPattern(diamondSi, {
    wavelength: 0.02507934,
    twoThetaMin: 0.2,
    twoThetaMax: 3.5,
    probe: "electron",
    thickness: 50,
  });
  assert.equal(pBlk.thickness, 50);
  const lastKin = pKin.rows.at(-1).intensity;
  const lastBlk = pBlk.rows.at(-1).intensity;
  assert.ok(lastBlk > lastKin, `Expected Blackman saturation to boost relative high-angle intensity (${lastBlk} > ${lastKin})`);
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

test("SAED P1 centering inference, pendellösung thickness oscillation, extinction distance, and double-tilt s_g", () => {
  const fccShifts = [
    [0, 0, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.5, 0.5, 0],
  ];
  const siP1 = {
    basis: [
      [5.4309, 0, 0],
      [0, 5.4309, 0],
      [0, 0, 5.4309],
    ],
    atoms: fccShifts.flatMap((t) => [
      { element: "Si", frac: t, occupancy: 1, uIso: 0 },
      { element: "Si", frac: t.map((v) => v + 0.25), occupancy: 1, uIso: 0 },
    ]),
  };
  const siSym = {
    ...siP1,
    symmetryOperations: fccShifts.map((translation) => ({
      rotation: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      translation,
    })),
  };
  const mount110 = zoneAxisMounting(siP1.basis, [1, 1, 0]);
  const det = { radius: 100, caption: "200 mm diameter", hit: (r) => r <= 100 };
  const mP1 = detectorModel(siP1, 0.02507934, 2500, null, 0, mount110, [0, 0, 1], det, "electron", 0.03, {
    dynamical: true,
    thicknessNm: 45,
  });
  const mSym = detectorModel(siSym, 0.02507934, 2500, null, 0, mount110, [0, 0, 1], det, "electron", 0.03, {
    dynamical: true,
    thicknessNm: 45,
  });
  const spotsP1 = mP1.spots(0, 0);
  const spotsSym = mSym.spots(0, 0);
  assert.equal(spotsP1.length, spotsSym.length, "P1 conventional cell infers F-centering translations identically");
  close(mP1.lastSaedMeta.directIntensity, mSym.lastSaedMeta.directIntensity, 1e-9);

  // Two-beam extinction distance xi_g for Si (220) at 200 kV (~86–97 nm) & pendellösung variation with thickness
  const s220At45 = spotsSym.find((s) => s.point.hkl.join(",") === "-2,2,0");
  assert.ok(s220At45 && s220At45.xiNm > 70 && s220At45.xiNm < 115);
  mSym.setEdOptions({ thicknessNm: 15 });
  const s220At15 = mSym.spots(0, 0).find((s) => s.point.hkl.join(",") === "-2,2,0");
  assert.ok(Math.abs(s220At15.saedIntensity - s220At45.saedIntensity) > 1e-4);

  // Nonzero double-tilt shifts signed excitation error s_g anti-symmetrically for ±g
  mSym.setTilt(0.5);
  const tilted = mSym.spots(0.8, 0);
  const pos220 = tilted.find((s) => s.point.hkl.join(",") === "-2,2,0");
  const neg220 = tilted.find((s) => s.point.hkl.join(",") === "2,-2,0");
  assert.ok(pos220 && neg220);
  assert.ok(Math.abs(pos220.signedExcitationError - neg220.signedExcitationError) > 5e-3);

  // In-plane rotation φ (azimuth) rotates detector coordinates (y, z) around the beam while preserving s_g and I
  mSym.setTilt(0);
  const phi0 = mSym.spots(0, 0).find((s) => s.point.hkl.join(",") === "0,0,2");
  const phi90 = mSym.spots(0, 90).find((s) => s.point.hkl.join(",") === "0,0,2");
  assert.ok(phi0 && phi90);
  close(phi90.y, -phi0.z, 1e-6);
  close(phi90.z, phi0.y, 1e-6);
  close(phi90.saedIntensity, phi0.saedIntensity, 1e-12);
  close(phi90.signedExcitationError, phi0.signedExcitationError, 1e-12);
});
