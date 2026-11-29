import {
  SPACE_GROUPS,
  STRUCTURE_TEMPLATES,
  cellConstraints,
  cellVolume,
  enforceCellConstraints,
  extractEditableModel,
  findSpaceGroup,
  generateCif,
  parseFraction,
  searchSpaceGroups,
  spaceGroupByNumber,
} from "./space-groups.js";

const ELEMENT_RE = /^[A-Z][a-z]?$/;

export function createStructureEditor({
  getStructure,
  getRawCif,
  onApplyCif,
  onDownloadCif,
}) {
  const $ = (id) => document.getElementById(id);
  const root = $("tool-window-editor");
  if (!root) {
    return {
      syncFromStructure() {},
      loadTemplate() {},
      isEditing: () => false,
    };
  }

  let model = null;
  let activeTab = "cell";
  let applying = false;
  let internalApply = false;
  let sgOpen = false;
  const undoStack = [];
  const redoStack = [];
  const MAX_HISTORY = 50;

  const titleInput = $("editor-title");
  const sgInput = $("editor-sg-search");
  const sgList = $("editor-sg-list");
  const sgBadge = $("editor-sg-system");
  const volumeOut = $("editor-volume");
  const sitesBody = $("editor-sites-body");
  const cifArea = $("editor-cif-text");
  const statusEl = $("editor-status");
  const templateSelect = $("editor-template");
  const undoBtn = $("editor-undo");
  const redoBtn = $("editor-redo");
  const exportBtn = $("editor-export-cif");
  const cellFields = {
    a: $("editor-a"),
    b: $("editor-b"),
    c: $("editor-c"),
    alpha: $("editor-alpha"),
    beta: $("editor-beta"),
    gamma: $("editor-gamma"),
  };

  // Populate template dropdown
  if (templateSelect) {
    templateSelect.replaceChildren(
      new Option("New from template…", ""),
      ...STRUCTURE_TEMPLATES.map((t) => new Option(`${t.name} · ${t.subtitle}`, t.id)),
    );
  }

  function cloneModel(m) {
    if (!m) return null;
    return {
      title: m.title,
      spaceGroupNumber: m.spaceGroupNumber,
      spaceGroupHm: m.spaceGroupHm,
      system: m.system,
      cell: { ...m.cell },
      sites: m.sites.map((s) => ({ ...s })),
    };
  }

  function setStatus(message, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.toggle("is-error", isError);
  }

  function updateUndoButtons() {
    if (undoBtn) undoBtn.disabled = undoStack.length === 0;
    if (redoBtn) redoBtn.disabled = redoStack.length === 0;
  }

  function pushUndo(snapshot) {
    if (!snapshot) return;
    undoStack.push(cloneModel(snapshot));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    updateUndoButtons();
  }

  function switchTab(tab) {
    activeTab = tab;
    for (const btn of root.querySelectorAll(".editor-tabs button[data-editor-tab]")) {
      const active = btn.dataset.editorTab === tab;
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute("aria-selected", String(active));
    }
    for (const pane of root.querySelectorAll("[data-editor-pane]")) {
      pane.hidden = pane.dataset.editorPane !== tab;
    }
    if (tab === "cif" && cifArea) {
      cifArea.value = model ? generateCif(model) : (getRawCif?.() ?? "");
    }
  }

  for (const btn of root.querySelectorAll(".editor-tabs button[data-editor-tab]")) {
    btn.addEventListener("click", () => switchTab(btn.dataset.editorTab));
  }

  function renderCell() {
    if (!model) return;
    const sg = spaceGroupByNumber(model.spaceGroupNumber) ?? SPACE_GROUPS[0];
    model.spaceGroupNumber = sg.number;
    model.spaceGroupHm = sg.hm;
    model.system = sg.system;
    model.cell = enforceCellConstraints(model.cell, sg.system);

    if (titleInput) titleInput.value = model.title;
    if (sgInput && document.activeElement !== sgInput) {
      sgInput.value = `${sg.number} · ${sg.hm}`;
    }
    if (sgBadge) sgBadge.textContent = sg.system;

    const c = cellConstraints(sg.system);
    const locks = {
      a: false,
      b: c.lockB !== null,
      c: c.lockC !== null,
      alpha: c.lockAlpha !== null,
      beta: c.lockBeta !== null,
      gamma: c.lockGamma !== null,
    };
    for (const [key, input] of Object.entries(cellFields)) {
      if (!input) continue;
      input.value = String(Number(model.cell[key].toFixed(key.length > 1 ? 3 : 4)));
      input.disabled = locks[key];
      input.closest("label")?.classList.toggle("is-locked", locks[key]);
    }
    const vol = cellVolume(model.cell);
    if (volumeOut) {
      volumeOut.textContent = Number.isFinite(vol) ? `V = ${vol.toFixed(2)} Å³` : "Invalid cell";
    }
  }

  function renderSgDropdown(query = "") {
    if (!sgList) return;
    const matches = searchSpaceGroups(query, 24);
    sgList.replaceChildren(
      ...matches.map((sg) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "editor-sg-option";
        if (model && sg.number === model.spaceGroupNumber) btn.classList.add("is-selected");
        const num = document.createElement("span");
        num.className = "editor-sg-num";
        num.textContent = `#${sg.number}`;
        const hm = document.createElement("strong");
        hm.textContent = sg.hm;
        const sys = document.createElement("span");
        sys.className = "editor-sg-sys";
        sys.textContent = sg.system;
        btn.append(num, hm, sys);
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          chooseSpaceGroup(sg);
        });
        return btn;
      }),
    );
    sgList.hidden = matches.length === 0;
    sgOpen = !sgList.hidden;
  }

  function closeSgDropdown() {
    if (!sgList) return;
    sgList.hidden = true;
    sgOpen = false;
    if (model && sgInput) {
      const sg = spaceGroupByNumber(model.spaceGroupNumber) ?? SPACE_GROUPS[0];
      sgInput.value = `${sg.number} · ${sg.hm}`;
    }
  }

  function chooseSpaceGroup(sg) {
    if (!model || !sg) return;
    const prev = cloneModel(model);
    model.spaceGroupNumber = sg.number;
    model.spaceGroupHm = sg.hm;
    model.system = sg.system;
    model.cell = enforceCellConstraints(model.cell, sg.system);
    closeSgDropdown();
    renderCell();
    commitModel(prev, { keepCamera: true });
  }

  sgInput?.addEventListener("focus", () => {
    sgInput.select();
    renderSgDropdown("");
  });
  sgInput?.addEventListener("input", () => {
    renderSgDropdown(sgInput.value);
  });
  sgInput?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeSgDropdown();
      sgInput.blur();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const exact = findSpaceGroup(sgInput.value) ?? searchSpaceGroups(sgInput.value, 1)[0];
      if (exact) chooseSpaceGroup(exact);
    }
  });
  sgInput?.addEventListener("blur", () => {
    setTimeout(closeSgDropdown, 120);
  });

  function nextLabelFor(el) {
    const clean = ELEMENT_RE.test(el) ? el : "Si";
    const used = new Set((model?.sites ?? []).map((s) => s.label));
    for (let n = 1; n < 999; n++) {
      const candidate = `${clean}${n}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${clean}X`;
  }

  function renderSites() {
    if (!sitesBody || !model) return;
    const frag = document.createDocumentFragment();
    model.sites.forEach((site, idx) => {
      const tr = document.createElement("tr");

      const makeInput = (field, val, { width = "", type = "text", placeholder = "", aria = field } = {}) => {
        const input = document.createElement("input");
        input.type = type;
        input.value = String(val ?? "");
        input.placeholder = placeholder;
        input.setAttribute("aria-label", aria);
        input.spellcheck = false;
        input.autocomplete = "off";
        if (width) input.style.width = width;
        if (type === "number") {
          input.step = "any";
          input.inputMode = "decimal";
        }
        const commitField = () => {
          const prev = cloneModel(model);
          const raw = input.value.trim();
          if (field === "element") {
            const normalized = raw.length ? raw[0].toUpperCase() + raw.slice(1).toLowerCase() : "";
            if (!ELEMENT_RE.test(normalized)) {
              setStatus(`Invalid element symbol "${raw}" on row ${idx + 1}.`, true);
              input.value = site.element;
              return;
            }
            if (normalized === site.element) return;
            site.element = normalized;
            input.value = normalized;
          } else if (field === "label") {
            const clean = raw.replace(/\s+/g, "_") || nextLabelFor(site.element);
            if (clean === site.label) return;
            site.label = clean;
            input.value = clean;
          } else if (field === "x" || field === "y" || field === "z") {
            const parsed = parseFraction(raw);
            if (!Number.isFinite(parsed)) {
              setStatus(`Invalid coordinate "${raw}" (use decimal or fraction like 1/3).`, true);
              input.value = String(site[field]);
              return;
            }
            if (raw === String(site[field])) return;
            site[field] = raw;
          } else if (field === "occ") {
            const n = Number(raw);
            if (!Number.isFinite(n) || n <= 0 || n > 1) {
              setStatus("Occupancy must be between 0 and 1.", true);
              input.value = String(site.occ);
              return;
            }
            if (n === site.occ) return;
            site.occ = n;
          } else if (field === "bIso") {
            const n = Number(raw);
            if (!Number.isFinite(n) || n < 0 || n > 50) {
              setStatus("B_iso must be between 0 and 50 Å².", true);
              input.value = String(site.bIso);
              return;
            }
            if (n === site.bIso) return;
            site.bIso = n;
          }
          commitModel(prev, { keepCamera: true });
        };
        input.addEventListener("change", commitField);
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            input.blur();
          }
        });
        return input;
      };

      const tdLabel = document.createElement("td");
      tdLabel.append(makeInput("label", site.label, { aria: `Site ${idx + 1} label` }));
      const tdEl = document.createElement("td");
      tdEl.append(makeInput("element", site.element, { aria: `Site ${idx + 1} element` }));
      const tdX = document.createElement("td");
      tdX.append(makeInput("x", site.x, { placeholder: "0", aria: `Site ${idx + 1} x` }));
      const tdY = document.createElement("td");
      tdY.append(makeInput("y", site.y, { placeholder: "0", aria: `Site ${idx + 1} y` }));
      const tdZ = document.createElement("td");
      tdZ.append(makeInput("z", site.z, { placeholder: "0", aria: `Site ${idx + 1} z` }));
      const tdOcc = document.createElement("td");
      tdOcc.append(makeInput("occ", site.occ, { type: "number", aria: `Site ${idx + 1} occupancy` }));

      const tdAct = document.createElement("td");
      tdAct.className = "editor-site-actions";
      const dupBtn = document.createElement("button");
      dupBtn.type = "button";
      dupBtn.className = "icon-button";
      dupBtn.title = "Duplicate site";
      dupBtn.setAttribute("aria-label", `Duplicate ${site.label}`);
      dupBtn.textContent = "⧉";
      dupBtn.addEventListener("click", () => {
        const prev = cloneModel(model);
        const copy = {
          ...site,
          label: nextLabelFor(site.element),
          x: String(Number(((parseFraction(site.x) || 0) + 0.1).toFixed(4))),
        };
        model.sites.splice(idx + 1, 0, copy);
        renderSites();
        commitModel(prev, { keepCamera: true });
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-button delete-button";
      delBtn.title = "Remove site";
      delBtn.setAttribute("aria-label", `Remove ${site.label}`);
      delBtn.disabled = model.sites.length <= 1;
      delBtn.addEventListener("click", () => {
        if (model.sites.length <= 1) return;
        const prev = cloneModel(model);
        model.sites.splice(idx, 1);
        renderSites();
        commitModel(prev, { keepCamera: true });
      });

      tdAct.append(dupBtn, delBtn);
      tr.append(tdLabel, tdEl, tdX, tdY, tdZ, tdOcc, tdAct);
      frag.append(tr);
    });
    sitesBody.replaceChildren(frag);
  }

  function renderAll() {
    renderCell();
    renderSites();
    if (cifArea && activeTab === "cif") {
      cifArea.value = model ? generateCif(model) : (getRawCif?.() ?? "");
    }
  }

  function validateModel(m) {
    if (!m) return "No structure loaded.";
    for (const key of ["a", "b", "c"]) {
      if (!(Number(m.cell[key]) > 0.2 && Number(m.cell[key]) <= 500)) {
        return `Cell length ${key} must be between 0.2 and 500 Å.`;
      }
    }
    for (const key of ["alpha", "beta", "gamma"]) {
      if (!(Number(m.cell[key]) > 10 && Number(m.cell[key]) < 170)) {
        return `Cell angle ${key} must be between 10° and 170°.`;
      }
    }
    if (!Number.isFinite(cellVolume(m.cell))) return "Cell angles do not form a valid 3D lattice.";
    if (!m.sites.length) return "At least one atomic site is required.";
    return null;
  }

  function commitModel(prevSnapshot, { keepCamera = true, recordUndo = true } = {}) {
    const err = validateModel(model);
    if (err) {
      setStatus(err, true);
      return;
    }
    if (recordUndo && prevSnapshot) pushUndo(prevSnapshot);
    const cif = generateCif(model);
    if (cifArea && activeTab === "cif") cifArea.value = cif;
    const filename = `${(model.title || "custom").replace(/[^A-Za-z0-9._-]+/g, "_")}.cif`;
    applying = true;
    internalApply = true;
    setStatus("Updating structure…");
    onApplyCif(cif, filename, {
      keepCamera,
      onResult: (errorMsg, atomCount) => {
        applying = false;
        internalApply = false;
        if (errorMsg) {
          setStatus(errorMsg, true);
        } else {
          setStatus(`Applied · ${atomCount ?? "?"} atoms in cell`);
        }
      },
    });
  }

  // Title commit
  titleInput?.addEventListener("change", () => {
    if (!model) return;
    const next = titleInput.value.trim() || "Custom Structure";
    if (next === model.title) return;
    const prev = cloneModel(model);
    model.title = next;
    commitModel(prev, { keepCamera: true });
  });
  titleInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      titleInput.blur();
    }
  });

  // Cell parameter commits
  for (const [key, input] of Object.entries(cellFields)) {
    if (!input) continue;
    input.addEventListener("change", () => {
      if (!model) return;
      const val = Number(input.value);
      if (!Number.isFinite(val)) {
        renderCell();
        return;
      }
      const prev = cloneModel(model);
      model.cell[key] = val;
      model.cell = enforceCellConstraints(model.cell, model.system);
      renderCell();
      commitModel(prev, { keepCamera: true });
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        input.blur();
      }
    });
  }

  // Add site
  $("editor-add-site")?.addEventListener("click", () => {
    if (!model) return;
    const prev = cloneModel(model);
    const defaultEl = model.sites.some((s) => s.element === "O") ? "O" : "Si";
    const usedCoords = new Set(model.sites.map((s) => `${s.x},${s.y},${s.z}`));
    let x = "0.25", y = "0.25", z = "0.25";
    for (const cand of [
      ["0.25", "0.25", "0.25"],
      ["0.5", "0.5", "0"],
      ["0.5", "0", "0"],
      ["0", "0.5", "0"],
      ["0", "0", "0.5"],
      ["0.15", "0.15", "0.15"],
    ]) {
      if (!usedCoords.has(cand.join(","))) {
        [x, y, z] = cand;
        break;
      }
    }
    model.sites.push({
      label: nextLabelFor(defaultEl),
      element: defaultEl,
      x,
      y,
      z,
      occ: 1,
      bIso: 0.5,
    });
    renderSites();
    commitModel(prev, { keepCamera: true });
  });

  // Template selector
  function loadTemplate(id) {
    const tpl = STRUCTURE_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    const prev = cloneModel(model);
    const sg = spaceGroupByNumber(tpl.model.spaceGroupNumber) ?? SPACE_GROUPS[0];
    model = {
      title: tpl.model.title,
      spaceGroupNumber: sg.number,
      spaceGroupHm: sg.hm,
      system: sg.system,
      cell: enforceCellConstraints(tpl.model.cell, sg.system),
      sites: tpl.model.sites.map((s) => ({ ...s })),
    };
    renderAll();
    commitModel(prev, { keepCamera: false });
  }

  templateSelect?.addEventListener("change", () => {
    const id = templateSelect.value;
    if (!id) return;
    loadTemplate(id);
    templateSelect.value = "";
  });

  // Undo / Redo
  undoBtn?.addEventListener("click", () => {
    if (!undoStack.length) return;
    if (model) redoStack.push(cloneModel(model));
    model = undoStack.pop();
    updateUndoButtons();
    renderAll();
    commitModel(null, { keepCamera: true, recordUndo: false });
  });
  redoBtn?.addEventListener("click", () => {
    if (!redoStack.length) return;
    if (model) undoStack.push(cloneModel(model));
    model = redoStack.pop();
    updateUndoButtons();
    renderAll();
    commitModel(null, { keepCamera: true, recordUndo: false });
  });

  // Raw CIF tab actions
  $("editor-apply-cif")?.addEventListener("click", () => {
    const text = cifArea?.value?.trim();
    if (!text) {
      setStatus("CIF text is empty.", true);
      return;
    }
    const prev = cloneModel(model);
    applying = true;
    setStatus("Applying CIF…");
    const filename = `${(model?.title || "custom").replace(/[^A-Za-z0-9._-]+/g, "_")}.cif`;
    onApplyCif(text + "\n", filename, {
      keepCamera: true,
      onResult: (errorMsg, atomCount) => {
        applying = false;
        if (errorMsg) {
          setStatus(errorMsg, true);
        } else {
          if (prev) pushUndo(prev);
          syncFromStructure(getStructure(), { force: true });
          setStatus(`Applied CIF · ${atomCount ?? "?"} atoms in cell`);
        }
      },
    });
  });

  $("editor-copy-cif")?.addEventListener("click", async () => {
    const text = activeTab === "cif" && cifArea?.value ? cifArea.value : (model ? generateCif(model) : (getRawCif?.() ?? ""));
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied CIF to clipboard.");
    } catch {
      setStatus("Could not access clipboard.", true);
    }
  });

  // Export CIF download
  exportBtn?.addEventListener("click", () => {
    const text = activeTab === "cif" && cifArea?.value ? cifArea.value : (model ? generateCif(model) : (getRawCif?.() ?? ""));
    if (!text) return;
    const filename = `${(model?.title || "structure").replace(/[^A-Za-z0-9._-]+/g, "_")}.cif`;
    onDownloadCif(text, filename);
    setStatus(`Exported ${filename}`);
  });

  function syncFromStructure(structure, { force = false } = {}) {
    if (internalApply && !force) return;
    const extracted = extractEditableModel(structure);
    if (!extracted) return;
    model = extracted;
    if (!force) {
      undoStack.length = 0;
      redoStack.length = 0;
      updateUndoButtons();
      setStatus(`${structure.atoms?.length ?? 0} atoms in cell`);
    }
    renderAll();
  }

  switchTab("cell");
  updateUndoButtons();

  return {
    syncFromStructure,
    loadTemplate,
    isEditing: () => applying,
  };
}
