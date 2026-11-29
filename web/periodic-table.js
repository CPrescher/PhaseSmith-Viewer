import { elementColor } from "./elements.js";
import { availableChargesFor, formatTypeSymbol } from "./space-groups.js";

// [Z, Symbol, Name, row (1..9; 8=Lanthanides, 9=Actinides), col (1..18)]
const ELEMENTS = [
  [1,"H","Hydrogen",1,1],[2,"He","Helium",1,18],
  [3,"Li","Lithium",2,1],[4,"Be","Beryllium",2,2],[5,"B","Boron",2,13],[6,"C","Carbon",2,14],[7,"N","Nitrogen",2,15],[8,"O","Oxygen",2,16],[9,"F","Fluorine",2,17],[10,"Ne","Neon",2,18],
  [11,"Na","Sodium",3,1],[12,"Mg","Magnesium",3,2],[13,"Al","Aluminium",3,13],[14,"Si","Silicon",3,14],[15,"P","Phosphorus",3,15],[16,"S","Sulfur",3,16],[17,"Cl","Chlorine",3,17],[18,"Ar","Argon",3,18],
  [19,"K","Potassium",4,1],[20,"Ca","Calcium",4,2],[21,"Sc","Scandium",4,3],[22,"Ti","Titanium",4,4],[23,"V","Vanadium",4,5],[24,"Cr","Chromium",4,6],[25,"Mn","Manganese",4,7],[26,"Fe","Iron",4,8],[27,"Co","Cobalt",4,9],[28,"Ni","Nickel",4,10],[29,"Cu","Copper",4,11],[30,"Zn","Zinc",4,12],[31,"Ga","Gallium",4,13],[32,"Ge","Germanium",4,14],[33,"As","Arsenic",4,15],[34,"Se","Selenium",4,16],[35,"Br","Bromine",4,17],[36,"Kr","Krypton",4,18],
  [37,"Rb","Rubidium",5,1],[38,"Sr","Strontium",5,2],[39,"Y","Yttrium",5,3],[40,"Zr","Zirconium",5,4],[41,"Nb","Niobium",5,5],[42,"Mo","Molybdenum",5,6],[43,"Tc","Technetium",5,7],[44,"Ru","Ruthenium",5,8],[45,"Rh","Rhodium",5,9],[46,"Pd","Palladium",5,10],[47,"Ag","Silver",5,11],[48,"Cd","Cadmium",5,12],[49,"In","Indium",5,13],[50,"Sn","Tin",5,14],[51,"Sb","Antimony",5,15],[52,"Te","Tellurium",5,16],[53,"I","Iodine",5,17],[54,"Xe","Xenon",5,18],
  [55,"Cs","Cesium",6,1],[56,"Ba","Barium",6,2],[72,"Hf","Hafnium",6,4],[73,"Ta","Tantalum",6,5],[74,"W","Tungsten",6,6],[75,"Re","Rhenium",6,7],[76,"Os","Osmium",6,8],[77,"Ir","Iridium",6,9],[78,"Pt","Platinum",6,10],[79,"Au","Gold",6,11],[80,"Hg","Mercury",6,12],[81,"Tl","Thallium",6,13],[82,"Pb","Lead",6,14],[83,"Bi","Bismuth",6,15],[84,"Po","Polonium",6,16],[85,"At","Astatine",6,17],[86,"Rn","Radon",6,18],
  [87,"Fr","Francium",7,1],[88,"Ra","Radium",7,2],[104,"Rf","Rutherfordium",7,4],[105,"Db","Dubnium",7,5],[106,"Sg","Seaborgium",7,6],[107,"Bh","Bohrium",7,7],[108,"Hs","Hassium",7,8],[109,"Mt","Meitnerium",7,9],[110,"Ds","Darmstadtium",7,10],[111,"Rg","Roentgenium",7,11],[112,"Cn","Copernicium",7,12],[113,"Nh","Nihonium",7,13],[114,"Fl","Flerovium",7,14],[115,"Mc","Moscovium",7,15],[116,"Lv","Livermorium",7,16],[117,"Ts","Tennessine",7,17],[118,"Og","Oganesson",7,18],
  [57,"La","Lanthanum",8,4],[58,"Ce","Cerium",8,5],[59,"Pr","Praseodymium",8,6],[60,"Nd","Neodymium",8,7],[61,"Pm","Promethium",8,8],[62,"Sm","Samarium",8,9],[63,"Eu","Europium",8,10],[64,"Gd","Gadolinium",8,11],[65,"Tb","Terbium",8,12],[66,"Dy","Dysprosium",8,13],[67,"Ho","Holmium",8,14],[68,"Er","Erbium",8,15],[69,"Tm","Thulium",8,16],[70,"Yb","Ytterbium",8,17],[71,"Lu","Lutetium",8,18],
  [89,"Ac","Actinium",9,4],[90,"Th","Thorium",9,5],[91,"Pa","Protactinium",9,6],[92,"U","Uranium",9,7],[93,"Np","Neptunium",9,8],[94,"Pu","Plutonium",9,9],[95,"Am","Americium",9,10],[96,"Cm","Curium",9,11],[97,"Bk","Berkelium",9,12],[98,"Cf","Californium",9,13],[99,"Es","Einsteinium",9,14],[100,"Fm","Fermium",9,15],[101,"Md","Mendelevium",9,16],[102,"No","Nobelium",9,17],[103,"Lr","Lawrencium",9,18],
];

const BY_SYMBOL = new Map(ELEMENTS.map((e) => [e[1], e]));

export function createPeriodicTablePicker() {
  const dialog = document.createElement("dialog");
  dialog.id = "periodic-table-dialog";
  dialog.className = "ptable-dialog";
  dialog.setAttribute("aria-label", "Choose element and oxidation state");

  dialog.innerHTML = `
    <div class="ptable-head">
      <div class="ptable-title-group">
        <h3>Choose element</h3>
        <span class="ptable-hover-info" id="ptable-hover-info">Click an element, choose charge, or double-click to apply</span>
      </div>
      <div class="ptable-charge-bar" role="group" aria-label="Available oxidation states">
        <span class="ptable-charge-label">Charge</span>
        <div class="ptable-charge-pills" id="ptable-charge-pills"></div>
        <button type="button" class="primary ptable-apply" id="ptable-apply">Use Si</button>
      </div>
      <button type="button" class="window-button ptable-close" aria-label="Close periodic table">✕</button>
    </div>
    <div class="ptable-grid" id="ptable-grid"></div>
  `;
  document.body.append(dialog);

  const grid = dialog.querySelector("#ptable-grid");
  const hoverInfo = dialog.querySelector("#ptable-hover-info");
  const chargePills = dialog.querySelector("#ptable-charge-pills");
  const applyBtn = dialog.querySelector("#ptable-apply");
  const closeBtn = dialog.querySelector(".ptable-close");

  let activeElement = "Si";
  let activeCharge = 0;
  let onPickCallback = null;

  const formatCharge = (q) => (q === 0 ? "0" : q > 0 ? `+${q}` : String(q));

  function updateApplyLabel() {
    applyBtn.textContent = `Use ${formatTypeSymbol(activeElement, activeCharge)}`;
    const info = BY_SYMBOL.get(activeElement);
    if (info) {
      hoverInfo.textContent = `${info[0]} · ${info[2]} (${formatTypeSymbol(activeElement, activeCharge)})`;
    }
  }

  function renderChargePills() {
    const allowed = availableChargesFor(activeElement);
    if (!allowed.includes(activeCharge)) activeCharge = 0;
    chargePills.replaceChildren(
      ...allowed.map((q) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ptable-charge-btn";
        btn.dataset.charge = String(q);
        btn.textContent = formatCharge(q);
        btn.setAttribute("aria-pressed", String(q === activeCharge));
        btn.addEventListener("click", () => {
          activeCharge = q;
          for (const b of chargePills.querySelectorAll("button")) {
            b.setAttribute("aria-pressed", String(Number(b.dataset.charge) === activeCharge));
          }
          updateApplyLabel();
        });
        return btn;
      }),
    );
    updateApplyLabel();
  }

  function syncSelectedElement() {
    for (const btn of grid.querySelectorAll(".ptable-cell")) {
      btn.classList.toggle("is-selected", btn.dataset.symbol === activeElement);
    }
  }

  function confirmSelection() {
    const cb = onPickCallback;
    dialog.close();
    cb?.(activeElement, activeCharge);
  }

  for (const [z, sym, name, row, col] of ELEMENTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ptable-cell";
    btn.dataset.symbol = sym;
    btn.style.gridRow = String(row);
    btn.style.gridColumn = String(col);
    btn.style.setProperty("--el-color", elementColor(sym));
    btn.title = `${z} ${name} (${sym})`;
    btn.innerHTML = `<span class="ptable-z">${z}</span><strong class="ptable-sym">${sym}</strong>`;
    btn.addEventListener("click", () => {
      activeElement = sym;
      syncSelectedElement();
      renderChargePills();
    });
    btn.addEventListener("dblclick", () => {
      activeElement = sym;
      renderChargePills();
      confirmSelection();
    });
    grid.append(btn);
  }

  applyBtn.addEventListener("click", confirmSelection);
  closeBtn.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  return {
    open({ element = "Si", charge = 0, onPick }) {
      activeElement = element;
      activeCharge = Math.trunc(Number(charge) || 0);
      onPickCallback = onPick;
      syncSelectedElement();
      renderChargePills();
      if (!dialog.open) dialog.showModal();
    },
  };
}
