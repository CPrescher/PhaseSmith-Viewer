import test from "node:test";
import assert from "node:assert/strict";
import {
  SPACE_GROUPS,
  STRUCTURE_TEMPLATES,
  cellConstraints,
  cellVolume,
  crystalSystemForNumber,
  enforceCellConstraints,
  extractEditableModel,
  findSpaceGroup,
  formatCoordinate,
  generateCif,
  parseFraction,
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
