import test from "node:test";
import assert from "node:assert/strict";
import {
  SPACE_GROUPS,
  STRUCTURE_TEMPLATES,
  availableChargesFor,
  cellConstraints,
  cellVolume,
  crystalSystemForNumber,
  enforceCellConstraints,
  extractEditableModel,
  findSpaceGroup,
  formatCoordinate,
  formatHmDisplay,
  formatTypeSymbol,
  generateCif,
  parseFraction,
  parseTypeSymbol,
  searchSpaceGroups,
  spaceGroupByNumber,
} from "../web/space-groups.js";

test("all 230 International Tables space groups are present and uniquely numbered", () => {
  assert.equal(SPACE_GROUPS.length, 230);
  for (let i = 1; i <= 230; i++) {
    const sg = spaceGroupByNumber(i);
    assert.ok(sg, `missing space group #${i}`);
    assert.equal(sg.number, i);
    assert.ok(sg.hm.length >= 2);
  }
  assert.equal(findSpaceGroup("225")?.hm, "F m -3 m");
  assert.equal(findSpaceGroup("Fm-3m")?.number, 225);
  assert.equal(findSpaceGroup("P63/mmc")?.number, 194);
  assert.equal(findSpaceGroup("Pnma")?.number, 62);
  assert.equal(crystalSystemForNumber(1), "Triclinic");
  assert.equal(crystalSystemForNumber(14), "Monoclinic");
  assert.equal(crystalSystemForNumber(62), "Orthorhombic");
  assert.equal(crystalSystemForNumber(139), "Tetragonal");
  assert.equal(crystalSystemForNumber(166), "Trigonal");
  assert.equal(crystalSystemForNumber(194), "Hexagonal");
  assert.equal(crystalSystemForNumber(225), "Cubic");
});

test("searchSpaceGroups matches by number, symbol, and crystal system", () => {
  assert.equal(searchSpaceGroups("225")[0].number, 225);
  assert.equal(searchSpaceGroups("pnma")[0].number, 62);
  assert.ok(searchSpaceGroups("hexagonal").every((sg) => sg.system === "Hexagonal"));
  assert.ok(searchSpaceGroups("").length > 0);
});

test("crystal system cell constraints and volume", () => {
  const cubic = enforceCellConstraints({ a: 5.5, b: 3, c: 9, alpha: 80, beta: 70, gamma: 60 }, "Cubic");
  assert.deepEqual(cubic, { a: 5.5, b: 5.5, c: 5.5, alpha: 90, beta: 90, gamma: 90 });
  assert.ok(Math.abs(cellVolume(cubic) - 5.5 ** 3) < 1e-6);

  const hex = enforceCellConstraints({ a: 4, b: 9, c: 6, alpha: 80, beta: 80, gamma: 90 }, "Hexagonal");
  assert.deepEqual(hex, { a: 4, b: 4, c: 6, alpha: 90, beta: 90, gamma: 120 });
  assert.equal(cellConstraints("Triclinic").lockAlpha, null);
});

test("fraction parsing and coordinate formatting", () => {
  assert.ok(Math.abs(parseFraction("1/3") - 1 / 3) < 1e-12);
  assert.ok(Math.abs(parseFraction("-1/4") + 0.25) < 1e-12);
  assert.equal(parseFraction("0.5"), 0.5);
  assert.ok(Number.isNaN(parseFraction("1/0")));
  assert.ok(Number.isNaN(parseFraction("abc")));
  assert.equal(formatCoordinate(1 / 3), "1/3");
  assert.equal(formatCoordinate(2 / 3), "2/3");
  assert.equal(formatCoordinate(0.5), "0.5");
  assert.equal(formatCoordinate(0), "0");
});

test("generateCif emits valid CIF for every starter template and extractEditableModel roundtrips", () => {
  for (const tpl of STRUCTURE_TEMPLATES) {
    const cif = generateCif(tpl.model);
    assert.match(cif, /^data_/);
    assert.match(cif, /_space_group_IT_number \d+/);
    assert.match(cif, /_cell_length_a /);
    assert.match(cif, /loop_\n_atom_site_label/);
  }
  const extracted = extractEditableModel({
    formula: "SrTiO3",
    metadata: { space_group_number: "221", chemical_name_common: "Perovskite" },
    cell: { a: 3.905, b: 3.905, c: 3.905, alpha: 90, beta: 90, gamma: 90 },
    independentSites: [
      { label: "Sr1", element: "Sr", frac: [0, 0, 0], occupancy: 1, bIso: 0.6 },
      { label: "Ti1", element: "Ti", frac: [0.5, 0.5, 0.5], occupancy: 1, bIso: 0.4 },
    ],
  });
  assert.equal(extracted.spaceGroupNumber, 221);
  assert.equal(extracted.system, "Cubic");
  assert.equal(extracted.sites.length, 2);
});

test("availableChargesFor, overbar H-M formatting, and anisotropic U_ij CIF output", () => {
  assert.deepEqual(availableChargesFor("O"), [-2, 0]);
  assert.deepEqual(availableChargesFor("Fe"), [0, 2, 3]);
  assert.deepEqual(availableChargesFor("Ar"), [0]);
  assert.equal(formatHmDisplay("F m -3 m"), "F m 3\u0304 m");
  assert.equal(formatHmDisplay("P 63/m m c"), "P 6\u2083/m m c");
  assert.equal(findSpaceGroup("F m 3\u0304 m")?.number, 225);
  assert.equal(formatTypeSymbol("Fe", 3), "Fe3+");
  assert.equal(formatTypeSymbol("O", -2), "O2-");
  assert.deepEqual(parseTypeSymbol("Fe3+"), { element: "Fe", charge: 3 });

  const cif = generateCif({
    title: "Aniso Test",
    spaceGroupNumber: 221,
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    sites: [
      { label: "Fe1", element: "Fe", charge: 3, x: "0", y: "0", z: "0", occ: 1, bIso: 0.5, aniso: { u11: 0.01, u22: 0.02, u33: 0.03, u12: 0, u13: 0, u23: 0 } },
    ],
  });
  assert.match(cif, /Fe1 Fe3\+/);
  assert.match(cif, /_atom_site_aniso_U_11/);
  assert.match(cif, /Fe1 0\.01 0\.02 0\.03 0 0 0/);
});

test("extractEditableModel preserves explicit CIF symops and ignores trailing non-loop tags", () => {
  const rawCif = [
    "data_albite_test",
    "_symmetry_space_group_name_H-M 'C -1'",
    "loop_",
    "_space_group_symop_operation_xyz",
    "x,y,z",
    "-x,-y,-z",
    "x+1/2,y+1/2,z",
    "-x+1/2,-y+1/2,-z",
    "_cell_length_a 8.138",
    "_chemical_name_mineral",
    ";",
    "Albite multiline comment",
    ";",
  ].join("\n");
  const model = extractEditableModel(
    {
      formula: "NaAlSi3O8",
      metadata: { space_group_number: "2" },
      cell: { a: 8.138, b: 12.789, c: 7.156, alpha: 94.33, beta: 116.57, gamma: 87.65 },
      independentSites: [{ label: "Na1", element: "Na", frac: [0.27, 0.99, 0.14], occupancy: 1 }],
    },
    rawCif,
  );
  assert.equal(model.originalSpaceGroupHm, "C -1");
  assert.deepEqual(model.symops, ["x,y,z", "-x,-y,-z", "x+1/2,y+1/2,z", "-x+1/2,-y+1/2,-z"]);
});
