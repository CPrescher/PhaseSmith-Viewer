// Complete 230 International Tables space groups, crystal-system cell constraints,
// fractional-coordinate parsing/formatting, CIF generation, and starter templates.
import { ionicEntries } from "./atom-radii.js";

// Chemically valid common oxidation states for elements not in Shannon's mineral subset.
const EXTRA_OXIDATION_STATES = {
  H: [-1, 1],
  He: [], Ne: [], Ar: [], Kr: [], Xe: [], Rn: [], Og: [],
  C: [-4, 4], N: [-3, 3, 5],
  Sc: [3], V: [2, 3, 4, 5], Ga: [3], Ge: [2, 4], As: [-3, 3, 5], Se: [-2, 4, 6],
  Y: [3], Nb: [5], Mo: [4, 6], Tc: [4, 7], Ru: [3, 4], Rh: [3], Pd: [2, 4], Ag: [1], Cd: [2],
  In: [3], Sn: [2, 4], Sb: [-3, 3, 5], Te: [-2, 4, 6],
  La: [3], Ce: [3, 4], Pr: [3, 4], Nd: [3], Pm: [3], Sm: [2, 3], Eu: [2, 3], Gd: [3],
  Tb: [3, 4], Dy: [3], Ho: [3], Er: [3], Tm: [3], Yb: [2, 3], Lu: [3],
  Hf: [4], Ta: [5], W: [4, 6], Re: [4, 7], Os: [4], Ir: [3, 4], Pt: [2, 4], Au: [1, 3], Hg: [1, 2],
  Tl: [1, 3], Pb: [2, 4], Bi: [3, 5],
  Ac: [3], Th: [4], Pa: [5], U: [4, 6], Np: [4, 5], Pu: [3, 4],
};

export function availableChargesFor(element) {
  const el = String(element ?? "").trim();
  const shannon = ionicEntries(el);
  const set = new Set([0]);
  if (shannon.length) {
    for (const entry of shannon) set.add(entry.charge);
  } else if (Object.prototype.hasOwnProperty.call(EXTRA_OXIDATION_STATES, el)) {
    for (const q of EXTRA_OXIDATION_STATES[el]) set.add(q);
  }
  return [...set].sort((a, b) => a - b);
}

export const CRYSTAL_SYSTEMS = [
  "Triclinic",
  "Monoclinic",
  "Orthorhombic",
  "Tetragonal",
  "Trigonal",
  "Hexagonal",
  "Cubic",
];

// Standard Hermann-Mauguin symbols for IT numbers 1..230.
const HM_BY_NUMBER = [
  "", // 0 unused
  // Triclinic (1-2)
  "P 1", "P -1",
  // Monoclinic (3-15)
  "P 2", "P 21", "C 2", "P m", "P c", "C m", "C c", "P 2/m", "P 21/m", "C 2/m", "P 2/c", "P 21/c", "C 2/c",
  // Orthorhombic (16-74)
  "P 2 2 2", "P 2 2 21", "P 21 21 2", "P 21 21 21", "C 2 2 21", "C 2 2 2", "F 2 2 2", "I 2 2 2", "I 21 21 21",
  "P m m 2", "P m c 21", "P c c 2", "P m a 2", "P c a 21", "P n c 2", "P m n 21", "P b a 2", "P n a 21", "P n n 2",
  "C m m 2", "C m c 21", "C c c 2", "A m m 2", "A b m 2", "A m a 2", "A b a 2", "F m m 2", "F d d 2", "I m m 2", "I b a 2", "I m a 2",
  "P m m m", "P n n n", "P c c m", "P b a n", "P m m a", "P n n a", "P m n a", "P c c a", "P b a m", "P c c n",
  "P b c m", "P n n m", "P m m n", "P b c n", "P b c a", "P n m a", "C m c m", "C m c a", "C m m m", "C c c m",
  "C m m a", "C c c a", "F m m m", "F d d d", "I m m m", "I b a m", "I b c a", "I m m a",
  // Tetragonal (75-142)
  "P 4", "P 41", "P 42", "P 43", "I 4", "I 41", "P -4", "I -4",
  "P 4/m", "P 42/m", "P 4/n", "P 42/n", "I 4/m", "I 41/a",
  "P 4 2 2", "P 4 21 2", "P 41 2 2", "P 41 21 2", "P 42 2 2", "P 42 21 2", "P 43 2 2", "P 43 21 2", "I 4 2 2", "I 41 2 2",
  "P 4 m m", "P 4 b m", "P 42 c m", "P 42 n m", "P 4 c c", "P 4 n c", "P 42 m c", "P 42 b c", "I 4 m m", "I 4 c m", "I 41 m d", "I 41 c d",
  "P -4 2 m", "P -4 2 c", "P -4 21 m", "P -4 21 c", "P -4 m 2", "P -4 c 2", "P -4 b 2", "P -4 n 2", "I -4 m 2", "I -4 c 2", "I -4 2 m", "I -4 2 d",
  "P 4/m m m", "P 4/m c c", "P 4/n b m", "P 4/n n c", "P 4/m b m", "P 4/m n c", "P 4/n m m", "P 4/n c c",
  "P 42/m m c", "P 42/m c m", "P 42/n b c", "P 42/n n m", "P 42/m b c", "P 42/m n m", "P 42/n m c", "P 42/n c m",
  "I 4/m m m", "I 4/m c m", "I 41/a m d", "I 41/a c d",
  // Trigonal (143-167)
  "P 3", "P 31", "P 32", "R 3", "P -3", "R -3",
  "P 3 1 2", "P 3 2 1", "P 31 1 2", "P 31 2 1", "P 32 1 2", "P 32 2 1", "R 3 2",
  "P 3 m 1", "P 3 1 m", "P 3 c 1", "P 3 1 c", "R 3 m", "R 3 c",
  "P -3 1 m", "P -3 1 c", "P -3 m 1", "P -3 c 1", "R -3 m", "R -3 c",
  // Hexagonal (168-194)
  "P 6", "P 61", "P 65", "P 62", "P 64", "P 63", "P -6", "P 6/m", "P 63/m",
  "P 6 2 2", "P 61 2 2", "P 65 2 2", "P 62 2 2", "P 64 2 2", "P 63 2 2",
  "P 6 m m", "P 6 c c", "P 63 c m", "P 63 m c",
  "P -6 m 2", "P -6 c 2", "P -6 2 m", "P -6 2 c",
  "P 6/m m m", "P 6/m c c", "P 63/m c m", "P 63/m m c",
  // Cubic (195-230)
  "P 2 3", "F 2 3", "I 2 3", "P 21 3", "I 21 3",
  "P m -3", "P n -3", "F m -3", "F d -3", "I m -3", "P a -3", "I a -3",
  "P 4 3 2", "P 42 3 2", "F 4 3 2", "F 41 3 2", "I 4 3 2", "P 43 3 2", "P 41 3 2", "I 41 3 2",
  "P -4 3 m", "F -4 3 m", "I -4 3 m", "P -4 3 n", "F -4 3 c", "I -4 3 d",
  "P m -3 m", "P n -3 n", "P m -3 n", "P n -3 m", "F m -3 m", "F m -3 c", "F d -3 m", "F d -3 c", "I m -3 m", "I a -3 d",
];

export function crystalSystemForNumber(num) {
  const n = Number(num);
  if (n >= 1 && n <= 2) return "Triclinic";
  if (n >= 3 && n <= 15) return "Monoclinic";
  if (n >= 16 && n <= 74) return "Orthorhombic";
  if (n >= 75 && n <= 142) return "Tetragonal";
  if (n >= 143 && n <= 167) return "Trigonal";
  if (n >= 168 && n <= 194) return "Hexagonal";
  if (n >= 195 && n <= 230) return "Cubic";
  return "Triclinic";
}

const SUB_DIGITS = { "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅" };
const UNSUB_DIGITS = { "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5" };

export function formatHmDisplay(hm) {
  return String(hm ?? "")
    .replace(/-([1346])/g, "$1\u0304")
    .replace(/([2346])([1-5])(?=\b|\/|\s|$)/g, (_, axis, sub) => axis + (SUB_DIGITS[sub] ?? sub));
}

const normHm = (s) =>
  String(s ?? "")
    .replace(/([1346])\u0304/g, "-$1")
    .replace(/[₁₂₃₄₅]/g, (ch) => UNSUB_DIGITS[ch] ?? ch)
    .replace(/\s+/g, "")
    .toLowerCase();

export const SPACE_GROUPS = HM_BY_NUMBER.slice(1).map((hm, idx) => {
  const number = idx + 1;
  return {
    number,
    hm,
    compact: hm.replace(/\s+/g, ""),
    norm: normHm(hm),
    system: crystalSystemForNumber(number),
  };
});

export function spaceGroupByNumber(num) {
  const n = Math.trunc(Number(num));
  return n >= 1 && n <= 230 ? SPACE_GROUPS[n - 1] : null;
}

export function findSpaceGroup(query) {
  const q = String(query ?? "").trim();
  if (!q) return null;
  if (/^\d{1,3}$/.test(q)) return spaceGroupByNumber(Number(q));
  const nq = normHm(q);
  // Exact match on normalized H-M symbol (also allow omitting minus on -3/-4/-6 if unambiguous)
  return SPACE_GROUPS.find((sg) => sg.norm === nq) ?? null;
}

export function searchSpaceGroups(query, limit = 230) {
  const q = String(query ?? "").trim();
  if (!q) {
    return SPACE_GROUPS.slice(0, limit);
  }
  const nq = normHm(q);
  const numMatch = /^\d{1,3}$/.test(q) ? Number(q) : null;
  const scored = [];
  for (const sg of SPACE_GROUPS) {
    let score = 0;
    if (numMatch !== null && sg.number === numMatch) score = 100;
    else if (sg.norm === nq) score = 95;
    else if (String(sg.number).startsWith(q)) score = 70;
    else if (sg.norm.startsWith(nq)) score = 60;
    else if (sg.norm.includes(nq) || sg.system.toLowerCase().includes(nq)) score = 30;
    if (score > 0) scored.push({ sg, score });
  }
  scored.sort((a, b) => b.score - a.score || a.sg.number - b.sg.number);
  return scored.slice(0, limit).map((x) => x.sg);
}

export function cellConstraints(system) {
  switch (system) {
    case "Cubic":
      return { lockB: "a", lockC: "a", lockAlpha: 90, lockBeta: 90, lockGamma: 90 };
    case "Tetragonal":
      return { lockB: "a", lockC: null, lockAlpha: 90, lockBeta: 90, lockGamma: 90 };
    case "Orthorhombic":
      return { lockB: null, lockC: null, lockAlpha: 90, lockBeta: 90, lockGamma: 90 };
    case "Hexagonal":
    case "Trigonal":
      return { lockB: "a", lockC: null, lockAlpha: 90, lockBeta: 90, lockGamma: 120 };
    case "Monoclinic":
      return { lockB: null, lockC: null, lockAlpha: 90, lockBeta: null, lockGamma: 90 };
    default:
      return { lockB: null, lockC: null, lockAlpha: null, lockBeta: null, lockGamma: null };
  }
}

export function enforceCellConstraints(cell, system) {
  const c = cellConstraints(system);
  const a = Number(cell.a) > 0 ? Number(cell.a) : 5;
  const b = c.lockB === "a" ? a : Number(cell.b) > 0 ? Number(cell.b) : a;
  const clen = c.lockC === "a" ? a : Number(cell.c) > 0 ? Number(cell.c) : a;
  const alpha = c.lockAlpha ?? (Number(cell.alpha) > 0 && Number(cell.alpha) < 180 ? Number(cell.alpha) : 90);
  const beta = c.lockBeta ?? (Number(cell.beta) > 0 && Number(cell.beta) < 180 ? Number(cell.beta) : 90);
  const gamma = c.lockGamma ?? (Number(cell.gamma) > 0 && Number(cell.gamma) < 180 ? Number(cell.gamma) : 90);
  return { a, b, c: clen, alpha, beta, gamma };
}

export function cellVolume(cell) {
  const { a, b, c, alpha, beta, gamma } = cell;
  const d2r = Math.PI / 180;
  const ca = Math.cos(alpha * d2r), cb = Math.cos(beta * d2r), cg = Math.cos(gamma * d2r);
  const rad = 1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg;
  return rad > 0 ? a * b * c * Math.sqrt(rad) : NaN;
}

// Parse decimals or simple fractions like "1/3", "-1/4", "2/3", "0.5"
export function parseFraction(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  const s = String(raw ?? "").trim();
  if (!s) return NaN;
  const frac = s.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
  if (frac) {
    const num = Number(frac[1]), den = Number(frac[2]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return NaN;
    return num / den;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const NICE_DENOMS = [2, 3, 4, 6, 8, 12];
export function formatCoordinate(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) < 1e-6) return "0";
  if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n));
  for (const d of NICE_DENOMS) {
    const k = Math.round(n * d);
    if (Math.abs(n - k / d) < 5e-5) {
      // Only show fraction for thirds/sixths/twelfths; keep 0.5 / 0.25 / 0.75 as clean decimals
      if (d === 3 || d === 6 || d === 12) return `${k}/${d}`;
      return String(Number((k / d).toFixed(4)));
    }
  }
  return String(Number(n.toFixed(5)));
}

const fmtNum = (val, decimals = 5) => {
  const n = Number(val);
  if (!Number.isFinite(n)) return "0";
  return String(Number(n.toFixed(decimals)));
};

function quoteCifString(text) {
  const clean = String(text ?? "").replace(/[\r\n]+/g, " ").trim() || "Custom";
  if (!clean.includes("'")) return `'${clean}'`;
  if (!clean.includes('"')) return `"${clean}"`;
  return `'${clean.replace(/'/g, "")}'`;
}

function sanitizeDataBlock(title) {
  const slug = String(title ?? "")
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `data_${slug || "custom_structure"}`;
}

export const EIGHT_PI_SQ = 8 * Math.PI * Math.PI;

export function formatTypeSymbol(element, charge = 0) {
  const el = String(element ?? "Si").trim() || "Si";
  const q = Math.trunc(Number(charge) || 0);
  if (q === 0) return el;
  const sign = q > 0 ? "+" : "-";
  const mag = Math.abs(q);
  return mag === 1 ? `${el}${sign}` : `${el}${mag}${sign}`;
}

export function parseTypeSymbol(raw) {
  const s = String(raw ?? "").trim();
  const m = s.match(/^([A-Z][a-z]?)(?:(\d+)?([+-])|([+-])(\d+))?$/);
  if (!m) return { element: "Si", charge: 0 };
  const element = m[1];
  let charge = 0;
  if (m[3]) {
    const mag = m[2] ? Number(m[2]) : 1;
    charge = m[3] === "+" ? mag : -mag;
  } else if (m[4]) {
    const mag = m[5] ? Number(m[5]) : 1;
    charge = m[4] === "+" ? mag : -mag;
  }
  return { element, charge };
}

export function generateCif(model) {
  const title = String(model.title ?? "Custom Structure").trim() || "Custom Structure";
  const sg = spaceGroupByNumber(model.spaceGroupNumber) ?? findSpaceGroup(model.spaceGroupHm) ?? SPACE_GROUPS[0];
  const cell = enforceCellConstraints(model.cell ?? {}, sg.system);
  const sites = Array.isArray(model.sites) ? model.sites : [];
  const useUiso = model.adpMode === "U_iso";

  const hasCustomSymops = Array.isArray(model.symops) && model.symops.length > 0;
  const hmOut = (hasCustomSymops && model.originalSpaceGroupHm) ? model.originalSpaceGroupHm : sg.hm;

  const lines = [
    sanitizeDataBlock(title),
    `_chemical_name_common ${quoteCifString(title)}`,
    `_space_group_IT_number ${sg.number}`,
    `_space_group_name_H-M_alt '${hmOut}'`,
    `_cell_length_a ${fmtNum(cell.a, 5)}`,
    `_cell_length_b ${fmtNum(cell.b, 5)}`,
    `_cell_length_c ${fmtNum(cell.c, 5)}`,
    `_cell_angle_alpha ${fmtNum(cell.alpha, 4)}`,
    `_cell_angle_beta ${fmtNum(cell.beta, 4)}`,
    `_cell_angle_gamma ${fmtNum(cell.gamma, 4)}`,
  ];

  if (hasCustomSymops) {
    lines.push("", "loop_", "_space_group_symop_operation_xyz");
    for (const op of model.symops) {
      const clean = String(op).trim().replace(/^['"]|['"]$/g, "");
      if (clean) lines.push(`'${clean}'`);
    }
  }

  lines.push(
    "",
    "loop_",
    "_atom_site_label",
    "_atom_site_type_symbol",
    "_atom_site_fract_x",
    "_atom_site_fract_y",
    "_atom_site_fract_z",
    "_atom_site_occupancy",
    useUiso ? "_atom_site_U_iso_or_equiv" : "_atom_site_B_iso_or_equiv",
  );

  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    const el = String(s.element ?? "Si").trim() || "Si";
    const typeSym = formatTypeSymbol(el, s.charge ?? 0);
    const label = (String(s.label ?? "").trim() || `${el}${i + 1}`).replace(/\s+/g, "_");
    const x = parseFraction(s.x);
    const y = parseFraction(s.y);
    const z = parseFraction(s.z);
    const occ = Number.isFinite(Number(s.occ)) ? Math.max(0.001, Math.min(1, Number(s.occ))) : 1;
    const bIso = Number.isFinite(Number(s.bIso)) && Number(s.bIso) >= 0 ? Number(s.bIso) : 0.5;
    const adpVal = useUiso ? bIso / EIGHT_PI_SQ : bIso;
    lines.push(
      `${label} ${typeSym} ${fmtNum(Number.isFinite(x) ? x : 0, 6)} ${fmtNum(Number.isFinite(y) ? y : 0, 6)} ${fmtNum(Number.isFinite(z) ? z : 0, 6)} ${fmtNum(occ, 4)} ${fmtNum(adpVal, useUiso ? 5 : 4)}`,
    );
  }

  const anisoSites = sites
    .map((s, i) => ({ s, label: (String(s.label ?? "").trim() || `${String(s.element ?? "Si").trim() || "Si"}${i + 1}`).replace(/\s+/g, "_") }))
    .filter(({ s }) => s.aniso && typeof s.aniso === "object");
  if (anisoSites.length) {
    lines.push(
      "",
      "loop_",
      "_atom_site_aniso_label",
      "_atom_site_aniso_U_11",
      "_atom_site_aniso_U_22",
      "_atom_site_aniso_U_33",
      "_atom_site_aniso_U_12",
      "_atom_site_aniso_U_13",
      "_atom_site_aniso_U_23",
    );
    for (const { s, label } of anisoSites) {
      const u = s.aniso;
      lines.push(
        `${label} ${fmtNum(u.u11 ?? 0.01, 5)} ${fmtNum(u.u22 ?? 0.01, 5)} ${fmtNum(u.u33 ?? 0.01, 5)} ${fmtNum(u.u12 ?? 0, 5)} ${fmtNum(u.u13 ?? 0, 5)} ${fmtNum(u.u23 ?? 0, 5)}`,
      );
    }
  }
  return lines.join("\n") + "\n";
}

function parseAnisoFromCif(rawCif) {
  const map = new Map();
  if (!rawCif || !rawCif.includes("_atom_site_aniso_")) return map;
  const lines = String(rawCif).split(/\r?\n/);
  let inLoop = false;
  let cols = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (/^loop_$/i.test(line)) {
      inLoop = true;
      cols = [];
      continue;
    }
    if (inLoop && line.startsWith("_")) {
      cols.push(line.toLowerCase());
      continue;
    }
    if (inLoop && cols.length) {
      const idxLabel = cols.indexOf("_atom_site_aniso_label");
      const idx11 = cols.indexOf("_atom_site_aniso_u_11");
      const idx22 = cols.indexOf("_atom_site_aniso_u_22");
      const idx33 = cols.indexOf("_atom_site_aniso_u_33");
      const idx12 = cols.indexOf("_atom_site_aniso_u_12");
      const idx13 = cols.indexOf("_atom_site_aniso_u_13");
      const idx23 = cols.indexOf("_atom_site_aniso_u_23");
      if (idxLabel < 0 || idx11 < 0 || idx22 < 0 || idx33 < 0) {
        inLoop = false;
        continue;
      }
      if (/^(data_|save_|stop_|global_)/i.test(line)) {
        inLoop = false;
        continue;
      }
      const tokens = line.split(/\s+/);
      const num = (idx) => {
        if (idx < 0 || idx >= tokens.length) return 0;
        const clean = tokens[idx].replace(/\([^)]*\)$/, "");
        const v = Number(clean);
        return Number.isFinite(v) ? v : 0;
      };
      if (tokens[idxLabel]) {
        map.set(tokens[idxLabel], {
          u11: num(idx11),
          u22: num(idx22),
          u33: num(idx33),
          u12: num(idx12),
          u13: num(idx13),
          u23: num(idx23),
        });
      }
    }
  }
  return map;
}

function tokenizeCifLine(line) {
  const tokens = [];
  const re = /'([^']*)'|"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    tokens.push(m[1] ?? m[2] ?? m[3]);
  }
  return tokens;
}

function parseSymopsFromCif(rawCif) {
  if (!rawCif) return null;
  const text = String(rawCif);
  if (!/(_symmetry_equiv_pos_as_xyz|_space_group_symop_operation_xyz)/i.test(text)) return null;
  const lines = text.split(/\r?\n/);
  let inLoop = false;
  let cols = [];
  let xyzCol = -1;
  const ops = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (/^loop_$/i.test(line)) {
      if (ops.length) break;
      inLoop = true;
      cols = [];
      xyzCol = -1;
      continue;
    }
    if (inLoop && line.startsWith("_")) {
      if (ops.length) break;
      const col = line.toLowerCase();
      cols.push(col);
      if (col === "_symmetry_equiv_pos_as_xyz" || col === "_space_group_symop_operation_xyz") {
        xyzCol = cols.length - 1;
      }
      continue;
    }
    if (inLoop && cols.length) {
      if (xyzCol < 0) {
        inLoop = false;
        continue;
      }
      if (/^(data_|save_|stop_|global_|_)/i.test(line)) {
        break;
      }
      const tokens = tokenizeCifLine(line);
      if (tokens[xyzCol]) ops.push(tokens[xyzCol].trim());
    }
  }
  return ops.length ? ops : null;
}

function parseSpaceGroupHmFromCif(rawCif) {
  if (!rawCif) return null;
  const m = String(rawCif).match(/^\s*(?:_space_group_name_H-M_alt|_symmetry_space_group_name_H-M)\s+(?:'([^']+)'|"([^"]+)"|(\S+))/im);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() || null : null;
}

export function extractEditableModel(structure, rawCif = "") {
  if (!structure) return null;
  const meta = structure.metadata ?? {};
  const sg =
    spaceGroupByNumber(structure.matchedGroup?.number) ??
    spaceGroupByNumber(meta.space_group_number) ??
    findSpaceGroup(structure.matchedGroup?.symbol) ??
    findSpaceGroup(meta.space_group_hm) ??
    SPACE_GROUPS[0];
  const cp = Array.isArray(structure.cellParameters) ? structure.cellParameters : null;
  const cell = {
    a: Number(cp?.[0] ?? structure.cell?.a) || 5,
    b: Number(cp?.[1] ?? structure.cell?.b) || 5,
    c: Number(cp?.[2] ?? structure.cell?.c) || 5,
    alpha: Number(cp?.[3] ?? structure.cell?.alpha) || 90,
    beta: Number(cp?.[4] ?? structure.cell?.beta) || 90,
    gamma: Number(cp?.[5] ?? structure.cell?.gamma) || 90,
  };
  const anisoMap = parseAnisoFromCif(rawCif);
  const rawSites = Array.isArray(structure.independentSites) && structure.independentSites.length
    ? structure.independentSites
    : structure.atoms ?? [];
  const sites = rawSites.map((s, i) => {
    const parsedSym = parseTypeSymbol(s.typeSymbol || s.element || "Si");
    const element = s.element || parsedSym.element || "Si";
    const allowed = availableChargesFor(element);
    const rawCharge = Number.isFinite(Number(s.charge)) ? Math.trunc(Number(s.charge)) : parsedSym.charge;
    const charge = allowed.includes(rawCharge) ? rawCharge : 0;
    const bIso = Number.isFinite(Number(s.bIso))
      ? Number(s.bIso)
      : Number.isFinite(Number(s.uIso))
        ? Number((s.uIso * EIGHT_PI_SQ).toFixed(4))
        : 0.5;
    const label = s.label || `${element}${i + 1}`;
    return {
      label,
      element,
      charge,
      x: formatCoordinate(s.frac?.[0] ?? 0),
      y: formatCoordinate(s.frac?.[1] ?? 0),
      z: formatCoordinate(s.frac?.[2] ?? 0),
      occ: Number.isFinite(Number(s.occupancy)) ? Number(s.occupancy) : 1,
      bIso,
      aniso: anisoMap.get(label) ?? null,
    };
  });
  const symops = parseSymopsFromCif(rawCif);
  const originalSpaceGroupHm =
    parseSpaceGroupHmFromCif(rawCif) ||
    meta.space_group_hm ||
    structure.matchedGroup?.symbol ||
    null;
  return {
    title: meta.chemical_name_mineral || meta.chemical_name_common || structure.name || structure.formula || structure.block || "Custom Structure",
    spaceGroupNumber: sg.number,
    spaceGroupHm: sg.hm,
    originalSpaceGroupHm,
    symops,
    system: sg.system,
    cell,
    sites,
  };
}

export const STRUCTURE_TEMPLATES = [
  {
    id: "empty-p1",
    name: "Empty P1 cell",
    subtitle: "Triclinic · 1 atom",
    model: {
      title: "Custom P1",
      spaceGroupNumber: 1,
      cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
      sites: [{ label: "Si1", element: "Si", x: "0", y: "0", z: "0", occ: 1, bIso: 0.5 }],
    },
  },
  {
    id: "fcc-cu",
    name: "FCC Metal (Cu)",
    subtitle: "Fm-3m (#225)",
    model: {
      title: "FCC Copper",
      spaceGroupNumber: 225,
      cell: { a: 3.615, b: 3.615, c: 3.615, alpha: 90, beta: 90, gamma: 90 },
      sites: [{ label: "Cu1", element: "Cu", x: "0", y: "0", z: "0", occ: 1, bIso: 0.5 }],
    },
  },
  {
    id: "bcc-fe",
    name: "BCC Metal (Fe)",
    subtitle: "Im-3m (#229)",
    model: {
      title: "BCC Iron",
      spaceGroupNumber: 229,
      cell: { a: 2.8665, b: 2.8665, c: 2.8665, alpha: 90, beta: 90, gamma: 90 },
      sites: [{ label: "Fe1", element: "Fe", x: "0", y: "0", z: "0", occ: 1, bIso: 0.5 }],
    },
  },
  {
    id: "hcp-mg",
    name: "HCP Metal (Mg)",
    subtitle: "P63/mmc (#194)",
    model: {
      title: "HCP Magnesium",
      spaceGroupNumber: 194,
      cell: { a: 3.209, b: 3.209, c: 5.211, alpha: 90, beta: 90, gamma: 120 },
      sites: [{ label: "Mg1", element: "Mg", x: "1/3", y: "2/3", z: "0.25", occ: 1, bIso: 0.5 }],
    },
  },
  {
    id: "rocksalt",
    name: "Rocksalt (NaCl)",
    subtitle: "Fm-3m (#225)",
    model: {
      title: "Rocksalt",
      spaceGroupNumber: 225,
      cell: { a: 5.64, b: 5.64, c: 5.64, alpha: 90, beta: 90, gamma: 90 },
      sites: [
        { label: "Na1", element: "Na", x: "0", y: "0", z: "0", occ: 1, bIso: 0.8 },
        { label: "Cl1", element: "Cl", x: "0.5", y: "0.5", z: "0.5", occ: 1, bIso: 0.8 },
      ],
    },
  },
  {
    id: "perovskite",
    name: "Cubic Perovskite (SrTiO₃)",
    subtitle: "Pm-3m (#221)",
    model: {
      title: "SrTiO3 Perovskite",
      spaceGroupNumber: 221,
      cell: { a: 3.905, b: 3.905, c: 3.905, alpha: 90, beta: 90, gamma: 90 },
      sites: [
        { label: "Sr1", element: "Sr", x: "0", y: "0", z: "0", occ: 1, bIso: 0.6 },
        { label: "Ti1", element: "Ti", x: "0.5", y: "0.5", z: "0.5", occ: 1, bIso: 0.4 },
        { label: "O1", element: "O", x: "0.5", y: "0.5", z: "0", occ: 1, bIso: 0.8 },
      ],
    },
  },
  {
    id: "diamond-si",
    name: "Diamond (Si)",
    subtitle: "Fd-3m (#227)",
    model: {
      title: "Silicon Diamond",
      spaceGroupNumber: 227,
      cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
      sites: [{ label: "Si1", element: "Si", x: "0", y: "0", z: "0", occ: 1, bIso: 0.5 }],
    },
  },
];
