import {
  EIGHT_PI_SQ,
  SPACE_GROUPS,
  STRUCTURE_TEMPLATES,
  availableChargesFor,
  cellConstraints,
  cellVolume,
  enforceCellConstraints,
  extractEditableModel,
  findSpaceGroup,
  formatHmDisplay,
  formatTypeSymbol,
  generateCif,
  parseFraction,
  searchSpaceGroups,
  spaceGroupByNumber,
} from "./space-groups.js";
import { elementColor } from "./elements.js";
import { createPeriodicTablePicker } from "./periodic-table.js";

const ELEMENT_RE = /^[A-Z][a-z]?$/;
const formatChargeLabel = (q) => (q === 0 ? "0" : q > 0 ? `+${q}` : String(q));
const formatChargeSup = (q) => {
  const n = Math.trunc(Number(q) || 0);
  if (n === 0) return "";
  const sign = n > 0 ? "+" : "−";
  const mag = Math.abs(n);
  return mag === 1 ? sign : `${mag}${sign}`;
};

const DUP_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V3.5a1.5 1.5 0 0 0-1.5-1.5H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h2"/></svg>`;

// Rubberband velocity curve matching the bond-cutoff tuner:
// deadzone near center, ultra-fine cubic ramp for small nudges, faster at edges.
function rubberbandRate(normOffset, maxRate) {
  const mag = Math.abs(normOffset);
  if (mag < 0.08) return 0;
  const t = Math.min(1, (mag - 0.08) / 0.92);
  return Math.sign(normOffset) * maxRate * (0.04 * t + 0.96 * t * t * t);
}

// Single-line rubberband velocity tuner (mirrors Bond Cutoff's speed track).
function createRubberbandTuner({ onLive, onCommit }) {
  const wrap = document.createElement("div");
  wrap.className = "cutoff-tuner editor-tuner";
  wrap.hidden = true;

  const row = document.createElement("div");
  row.className = "tuner-row";

  const badge = document.createElement("span");
  badge.className = "editor-tuner-badge";

  const down = document.createElement("button");
  down.type = "button";
  down.className = "step-button";
  down.textContent = "−";
  down.title = "Decrease";

  const up = document.createElement("button");
  up.type = "button";
  up.className = "step-button";
  up.textContent = "+";
  up.title = "Increase";

  const track = document.createElement("div");
  track.className = "speed-track";
  track.tabIndex = 0;
  track.setAttribute("role", "slider");
  track.title = "Hold & drag · farther = faster";
  for (const [cls, text] of [
    ["slow-left", "−"],
    ["slow-right", "+"],
  ]) {
    const mark = document.createElement("span");
    mark.className = `speed-mark ${cls}`;
    mark.textContent = text;
    mark.setAttribute("aria-hidden", "true");
    track.append(mark);
  }
  const trackHint = document.createElement("span");
  trackHint.className = "speed-caption";
  trackHint.textContent = "hold & drag";
  trackHint.setAttribute("aria-hidden", "true");
  const fill = document.createElement("span");
  fill.className = "speed-fill";
  fill.setAttribute("aria-hidden", "true");
  const knob = document.createElement("span");
  knob.className = "speed-knob";
  knob.setAttribute("aria-hidden", "true");
  track.append(trackHint, fill, knob);

  const done = document.createElement("button");
  done.type = "button";
  done.className = "icon-button done-button";
  done.textContent = "✓";
  done.title = "Close";

  row.append(badge, down, track, up, done);
  wrap.append(row);

  let active = null;
  let drag = null;

  function showDeflection(px) {
    track.style.setProperty("--deflect", `${px}px`);
    fill.style.left = px < 0 ? `calc(50% - ${-px}px)` : "50%";
    fill.style.width = `${Math.abs(px)}px`;
    track.classList.toggle("dragging", Boolean(drag));
  }

  function stopDrag(commit = true) {
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    if (track.hasPointerCapture?.(drag.pointer)) track.releasePointerCapture(drag.pointer);
    const changed = drag.changed;
    drag = null;
    window.removeEventListener("blur", stopOnBlur);
    showDeflection(0);
    if (commit && changed && active) {
      onCommit(active.title);
    }
  }
  const stopOnBlur = () => stopDrag(true);

  function clampVal(v, cfg) {
    if (cfg.min !== undefined) v = Math.max(cfg.min, v);
    if (cfg.max !== undefined) v = Math.min(cfg.max, v);
    return v;
  }

  function tick(now) {
    if (!drag || !active) return;
    if (!track.isConnected || wrap.hidden) return stopDrag(false);
    const dt = Math.min((now - drag.last) / 1000, 0.05);
    drag.last = now;
    const half = track.clientWidth / 2 || 1;
    const rate = drag.moved ? rubberbandRate(drag.offset / half, active.maxRate) : 0;
    if (rate) {
      drag.carry += rate * dt;
      const q = active.quantum;
      let val = active.getValue();
      let updated = false;
      while (Math.abs(drag.carry) >= q) {
        const sign = Math.sign(drag.carry);
        drag.carry -= sign * q;
        const next = clampVal(Number((val + sign * q).toFixed(5)), active);
        if (next === val) {
          drag.carry = 0;
          break;
        }
        val = next;
        updated = true;
      }
      if (updated) {
        drag.changed = true;
        active.setValue(val);
        onLive();
      }
    } else {
      drag.carry = 0;
    }
    drag.frame = requestAnimationFrame(tick);
  }

  track.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || drag || !active) return;
    e.preventDefault();
    track.focus({ preventScroll: true });
    track.setPointerCapture(e.pointerId);
    const rect = track.getBoundingClientRect();
    drag = {
      pointer: e.pointerId,
      centre: rect.left + rect.width / 2,
      startX: e.clientX,
      offset: 0,
      moved: false,
      changed: false,
      carry: 0,
      last: performance.now(),
      frame: 0,
    };
    window.addEventListener("blur", stopOnBlur);
    drag.frame = requestAnimationFrame(tick);
  });
  track.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3) return;
    drag.moved = true;
    const half = track.clientWidth / 2 || 1;
    drag.offset = Math.max(-half, Math.min(half, e.clientX - drag.centre));
    showDeflection(drag.offset);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    track.addEventListener(type, (e) => {
      if (drag && e.pointerId === drag.pointer) stopDrag(true);
    });
  }

  const nudge = (sign) => {
    if (!active) return;
    const next = clampVal(Number((active.getValue() + sign * active.step).toFixed(5)), active);
    active.setValue(next);
    onCommit(active.title);
  };
  down.addEventListener("mousedown", (e) => e.preventDefault());
  up.addEventListener("mousedown", (e) => e.preventDefault());
  done.addEventListener("mousedown", (e) => e.preventDefault());
  down.addEventListener("click", () => nudge(-1));
  up.addEventListener("click", () => nudge(1));
  done.addEventListener("click", () => close());

  function open(anchorContainer, cfg) {
    stopDrag(false);
    active = cfg;
    badge.textContent = cfg.badge || cfg.title;
    badge.title = cfg.title;
    anchorContainer.append(wrap);
    wrap.hidden = false;
    showDeflection(0);
  }

  function close() {
    stopDrag(true);
    active = null;
    wrap.hidden = true;
  }

  return { el: wrap, open, close, isOpen: () => !wrap.hidden };
}

export function createStructureEditor({
  getStructure,
  getRawCif,
  onApplyCif,
  onDownloadCif,
}) {
  const $ = (id) => document.getElementById(id);
  const root = $("tool-window-sites");
  if (!root) {
    return {
      syncFromStructure() {},
      loadTemplate() {},
      switchTab() {},
      selectSiteByLabel() {},
      openElementPickerByLabel() {},
      isEditing: () => false,
    };
  }

  const ptable = createPeriodicTablePicker();
  let model = null;
  let activeTab = "cell";
  let adpMode = "B_iso"; // "B_iso" | "U_iso"
  let selectedSiteIdx = 0;
  let applying = false;
  let internalApply = false;
  let previewTimer = 0;
  let lastPreviewAt = 0;
  let lastRoundtripMs = 40;
  let previewQueued = false;

  const titleInput = $("editor-title");
  const sgInput = $("editor-sg-search");
  const sgList = $("editor-sg-list");
  const sgBadge = $("editor-sg-system");
  const volumeOut = $("editor-volume");
  const siteTable = $("editor-site-table");
  const siteInspector = $("editor-site-inspector");
  const siteCountOut = $("editor-site-count");
  const cifArea = $("editor-cif-text");
  const statusEl = $("editor-status");
  const templateSelect = $("editor-template");
  const exportBtn = $("editor-export-cif");
  const cellGrid = root.querySelector(".editor-cell-grid");
  const cellFields = {
    a: $("editor-a"),
    b: $("editor-b"),
    c: $("editor-c"),
    alpha: $("editor-alpha"),
    beta: $("editor-beta"),
    gamma: $("editor-gamma"),
  };

  function schedulePreviewCommit() {
    if (applying) {
      previewQueued = true;
      return;
    }
    // Adaptive rate limiter: cap live recalculations at ~6.5 Hz on small cells
    // and back off automatically up to 450 ms on heavier structures.
    const minInterval = Math.max(150, Math.min(450, Math.round(lastRoundtripMs * 1.6)));
    const elapsed = performance.now() - lastPreviewAt;
    if (elapsed >= minInterval) {
      clearTimeout(previewTimer);
      previewTimer = 0;
      lastPreviewAt = performance.now();
      commitModel({ keepCamera: true, preview: true });
    } else if (!previewTimer) {
      previewTimer = setTimeout(() => {
        previewTimer = 0;
        if (applying) {
          previewQueued = true;
          return;
        }
        lastPreviewAt = performance.now();
        commitModel({ keepCamera: true, preview: true });
      }, minInterval - elapsed);
    }
  }

  const tuner = createRubberbandTuner({
    onLive: schedulePreviewCommit,
    onCommit: (label) => {
      clearTimeout(previewTimer);
      previewTimer = 0;
      previewQueued = false;
      commitModel({ keepCamera: true, label });
    },
  });

  // Dismiss rubberband tuner on click (after target button click fires so
  // closing the tuner never shifts a button out from under the pointer).
  document.addEventListener("click", (e) => {
    if (!tuner.isOpen()) return;
    if (tuner.el.contains(e.target)) return;
    if (e.target.closest?.(".esi-coord-field, .editor-site-table [data-axis], #site-table [data-axis], .editor-cell-grid label")) return;
    tuner.close();
  });

  if (templateSelect) {
    templateSelect.replaceChildren(
      new Option("New from template…", ""),
      ...STRUCTURE_TEMPLATES.map((t) => new Option(`${t.name} · ${t.subtitle}`, t.id)),
    );
  }

  function setStatus(message, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.toggle("is-error", isError);
  }

  function switchTab(tab) {
    tuner.close();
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
      cifArea.value = model ? generateCif({ ...model, adpMode }) : (getRawCif?.() ?? "");
    }
  }

  for (const btn of root.querySelectorAll(".editor-tabs button[data-editor-tab]")) {
    btn.addEventListener("click", () => switchTab(btn.dataset.editorTab));
  }

  for (const btn of root.querySelectorAll(".editor-adp-toggle button[data-adp-mode]")) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.adpMode === "U_iso" ? "U_iso" : "B_iso";
      if (next === adpMode) return;
      adpMode = next;
      for (const b of root.querySelectorAll(".editor-adp-toggle button[data-adp-mode]")) {
        b.setAttribute("aria-pressed", String(b.dataset.adpMode === adpMode));
      }
      renderSiteTable();
      renderInspector();
      if (activeTab === "cif" && cifArea && model) {
        cifArea.value = generateCif({ ...model, adpMode });
      }
    });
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
      sgInput.value = `${sg.number} · ${formatHmDisplay(sg.hm)}`;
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
    const matches = searchSpaceGroups(query, 230);
    let selectedEl = null;
    sgList.replaceChildren(
      ...matches.map((sg) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "editor-sg-option";
        if (model && sg.number === model.spaceGroupNumber) {
          btn.classList.add("is-selected");
          selectedEl = btn;
        }
        const num = document.createElement("span");
        num.className = "editor-sg-num";
        num.textContent = `#${sg.number}`;
        const hm = document.createElement("strong");
        hm.textContent = formatHmDisplay(sg.hm);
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
    if (selectedEl && !query.trim()) {
      requestAnimationFrame(() => selectedEl.scrollIntoView({ block: "center" }));
    }
  }

  function closeSgDropdown() {
    if (!sgList) return;
    sgList.hidden = true;
    if (model && sgInput) {
      const sg = spaceGroupByNumber(model.spaceGroupNumber) ?? SPACE_GROUPS[0];
      sgInput.value = `${sg.number} · ${formatHmDisplay(sg.hm)}`;
    }
  }

  function chooseSpaceGroup(sg) {
    if (!model || !sg) return;
    model.spaceGroupNumber = sg.number;
    model.spaceGroupHm = sg.hm;
    model.system = sg.system;
    model.cell = enforceCellConstraints(model.cell, sg.system);
    closeSgDropdown();
    renderCell();
    commitModel({ keepCamera: true, label: `Change space group (${formatHmDisplay(sg.hm)})` });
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
    setTimeout(closeSgDropdown, 140);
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

  // ---- Master-Detail Sites Tab --------------------------------------------

  function patchSiteRow(idx) {
    if (!model || !model.sites[idx]) return;
    const site = model.sites[idx];
    // Patch the unified #site-table row live during drags
    const tr = $("site-table")?.tBodies?.[0]?.rows?.[idx];
    if (tr) {
      tr.dataset.site = site.label;
      const cells = tr.cells;
      if (cells[0]) cells[0].textContent = site.label;
      if (cells[1]) {
        const dot = cells[1].querySelector(".site-el-dot");
        const sup = formatChargeSup(site.charge);
        if (dot) dot.style.background = elementColor(site.element);
        cells[1].innerHTML = `<span class="site-el-dot" style="background:${elementColor(site.element)}" aria-hidden="true"></span>${site.element}${sup ? `<sup>${sup}</sup>` : ""}`;
      }
      if (cells[2]) cells[2].textContent = String(site.x ?? "0");
      if (cells[3]) cells[3].textContent = String(site.y ?? "0");
      if (cells[4]) cells[4].textContent = String(site.z ?? "0");
      if (cells[5]) cells[5].textContent = String(Number((site.occ ?? 1).toFixed(3)));
    }
    if (!siteTable) return;
    const row = siteTable.querySelector(`.est-row[data-site="${idx}"]`);
    if (!row) return;
    const elCell = row.querySelector(".est-el");
    if (elCell) {
      const sup = formatChargeSup(site.charge);
      elCell.innerHTML = `<i style="background:${elementColor(site.element)}"></i><span>${site.element}${sup ? `<sup>${sup}</sup>` : ""}</span>`;
    }
    const labelCell = row.querySelector(".est-label");
    if (labelCell) labelCell.textContent = site.label;
    for (const axis of ["x", "y", "z"]) {
      const cell = row.querySelector(`[data-axis="${axis}"]`);
      if (cell) cell.textContent = String(site[axis] ?? "0");
    }
    const occCell = row.querySelector('[data-col="occ"]');
    if (occCell) occCell.textContent = String(Number((site.occ ?? 1).toFixed(3)));
    const flagsCell = row.querySelector(".est-flags");
    if (flagsCell) {
      const parts = [];
      if (site.aniso) parts.push('<b class="est-flag-aniso" title="Anisotropic tensor active">A</b>');
      if (Number(site.occ) < 0.999) parts.push('<b class="est-flag-occ" title="Partial occupancy">◐</b>');
      flagsCell.innerHTML = parts.join("");
    }
  }

  function selectSite(idx, { focusAxis = null, focusLabel = false, focusOcc = false } = {}) {
    if (!model || !model.sites.length) return;
    selectedSiteIdx = Math.max(0, Math.min(model.sites.length - 1, idx));
    if (siteTable) {
      for (const row of siteTable.querySelectorAll(".est-row[data-site]")) {
        const active = Number(row.dataset.site) === selectedSiteIdx;
        row.setAttribute("aria-selected", String(active));
        row.tabIndex = active ? 0 : -1;
      }
    }
    renderInspector();
    if (focusAxis) {
      const input = siteInspector?.querySelector(`.esi-field-${focusAxis} input`);
      if (input) {
        input.focus();
        input.select();
      }
    } else if (focusLabel) {
      const input = siteInspector?.querySelector(".esi-label-input");
      if (input) {
        input.focus();
        input.select();
      }
    } else if (focusOcc) {
      const input = siteInspector?.querySelector('.esi-thermal input[aria-label^="Occupancy"]');
      if (input) {
        input.focus();
        input.select();
      }
    }
  }

  function renderSiteTable() {
    if (!model) return;
    if (siteCountOut) siteCountOut.textContent = String(model.sites.length);
    selectedSiteIdx = Math.max(0, Math.min(model.sites.length - 1, selectedSiteIdx));
    if (!siteTable) return;
    siteTable.setAttribute("aria-rowcount", String(model.sites.length));

    const frag = document.createDocumentFragment();
    const head = document.createElement("div");
    head.className = "est-row est-head";
    head.setAttribute("role", "row");
    head.innerHTML = `
      <span role="columnheader">El</span>
      <span role="columnheader">Site</span>
      <span role="columnheader" class="est-num">x</span>
      <span role="columnheader" class="est-num">y</span>
      <span role="columnheader" class="est-num">z</span>
      <span role="columnheader" class="est-num est-wide">Occ</span>
      <span role="columnheader" aria-label="Flags"></span>
    `;
    frag.append(head);

    model.sites.forEach((site, idx) => {
      const row = document.createElement("div");
      row.className = "est-row";
      row.setAttribute("role", "row");
      row.dataset.site = String(idx);
      const isSelected = idx === selectedSiteIdx;
      row.setAttribute("aria-selected", String(isSelected));
      row.tabIndex = isSelected ? 0 : -1;

      const sup = formatChargeSup(site.charge);
      const flags = [];
      if (site.aniso) flags.push('<b class="est-flag-aniso" title="Anisotropic tensor active">A</b>');
      if (Number(site.occ) < 0.999) flags.push('<b class="est-flag-occ" title="Partial occupancy">◐</b>');

      row.innerHTML = `
        <span class="est-el" data-role="el" title="Double-click to pick element"><i style="background:${elementColor(site.element)}"></i><span>${site.element}${sup ? `<sup>${sup}</sup>` : ""}</span></span>
        <span class="est-label" title="Double-click to rename site">${site.label}</span>
        <span class="est-num" data-axis="x" title="Click to edit or nudge x">${site.x}</span>
        <span class="est-num" data-axis="y" title="Click to edit or nudge y">${site.y}</span>
        <span class="est-num" data-axis="z" title="Click to edit or nudge z">${site.z}</span>
        <span class="est-num est-wide" data-col="occ" title="Double-click to edit occupancy">${Number((site.occ ?? 1).toFixed(3))}</span>
        <span class="est-flags">${flags.join("")}</span>
      `;
      frag.append(row);
    });
    siteTable.replaceChildren(frag);
  }

  // Event delegation on the Master Site Table
  siteTable?.addEventListener("click", (e) => {
    const row = e.target.closest?.(".est-row[data-site]");
    if (!row) return;
    const idx = Number(row.dataset.site);
    const axisCell = e.target.closest?.("[data-axis]");
    selectSite(idx, { focusAxis: axisCell?.dataset.axis ?? null });
  });
  siteTable?.addEventListener("dblclick", (e) => {
    const row = e.target.closest?.(".est-row[data-site]");
    if (!row || !model) return;
    const idx = Number(row.dataset.site);
    if (e.target.closest?.('[data-role="el"]')) {
      selectSite(idx);
      openElementPickerFor(idx);
    } else if (e.target.closest?.(".est-label")) {
      selectSite(idx, { focusLabel: true });
    } else if (e.target.closest?.('[data-col="occ"]')) {
      selectSite(idx, { focusOcc: true });
    }
  });
  siteTable?.addEventListener("keydown", (e) => {
    if (!model || !model.sites.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectSite(Math.min(model.sites.length - 1, selectedSiteIdx + 1));
      siteTable.querySelector(`.est-row[data-site="${selectedSiteIdx}"]`)?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectSite(Math.max(0, selectedSiteIdx - 1));
      siteTable.querySelector(`.est-row[data-site="${selectedSiteIdx}"]`)?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      selectSite(selectedSiteIdx, { focusLabel: true });
    }
  });

  function openElementPickerFor(idx) {
    const site = model?.sites[idx];
    if (!site) return;
    ptable.open({
      element: site.element,
      charge: site.charge ?? 0,
      onPick: (nextEl, nextCharge) => {
        const oldDefaultPrefix = site.label.startsWith(site.element) && /^\d+$/.test(site.label.slice(site.element.length));
        site.element = nextEl;
        const allowed = availableChargesFor(nextEl);
        site.charge = allowed.includes(nextCharge) ? nextCharge : 0;
        if (oldDefaultPrefix) site.label = nextLabelFor(nextEl);
        patchSiteRow(idx);
        renderInspector();
        commitModel({ keepCamera: true, label: `Set site ${site.label} (${formatTypeSymbol(nextEl, site.charge)})` });
      },
    });
  }

  function renderInspector() {
    if (!siteInspector || !model || !model.sites.length) return;
    tuner.close();
    const idx = Math.max(0, Math.min(model.sites.length - 1, selectedSiteIdx));
    selectedSiteIdx = idx;
    const site = model.sites[idx];
    const useUiso = adpMode === "U_iso";

    siteInspector.setAttribute("aria-label", `Edit site ${site.label}`);
    siteInspector.replaceChildren();

    // Row 1: Element pill · Label input · Charge select · Duplicate / Delete SVG buttons
    const head = document.createElement("div");
    head.className = "esi-head";

    const elBtn = document.createElement("button");
    elBtn.type = "button";
    elBtn.className = "editor-el-btn esi-el-pill";
    elBtn.style.setProperty("--el", elementColor(site.element));
    elBtn.title = "Open periodic table to choose element & valid charge";
    elBtn.setAttribute("aria-label", `Pick element for ${site.label}`);
    const sup = formatChargeSup(site.charge);
    elBtn.innerHTML = `<i class="editor-el-dot" style="background:${elementColor(site.element)}"></i><span>${site.element}${sup ? `<sup>${sup}</sup>` : ""}</span><span class="esi-caret" aria-hidden="true">▾</span>`;
    elBtn.addEventListener("click", () => openElementPickerFor(idx));

    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.className = "esi-label-input";
    labelInput.value = site.label;
    labelInput.placeholder = "Site";
    labelInput.spellcheck = false;
    labelInput.autocomplete = "off";
    labelInput.setAttribute("aria-label", "Site label");
    labelInput.addEventListener("change", () => {
      const clean = labelInput.value.trim().replace(/\s+/g, "_") || nextLabelFor(site.element);
      if (clean === site.label) return;
      site.label = clean;
      labelInput.value = clean;
      patchSiteRow(idx);
      commitModel({ keepCamera: true, label: `Rename site ${clean}` });
    });
    labelInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); labelInput.blur(); }
    });

    const chSelect = document.createElement("select");
    chSelect.className = "esi-charge-select";
    chSelect.setAttribute("aria-label", `Oxidation charge for ${site.label}`);
    chSelect.title = "Oxidation state / charge";
    const allowedCharges = availableChargesFor(site.element);
    const curCharge = allowedCharges.includes(Math.trunc(Number(site.charge) || 0))
      ? Math.trunc(Number(site.charge) || 0)
      : 0;
    site.charge = curCharge;
    chSelect.replaceChildren(...allowedCharges.map((q) => new Option(formatChargeLabel(q), String(q))));
    chSelect.value = String(curCharge);
    chSelect.disabled = allowedCharges.length <= 1;
    chSelect.addEventListener("change", () => {
      const nextQ = Math.trunc(Number(chSelect.value) || 0);
      if (nextQ === (site.charge ?? 0)) return;
      site.charge = nextQ;
      patchSiteRow(idx);
      const nextSup = formatChargeSup(nextQ);
      elBtn.innerHTML = `<i class="editor-el-dot" style="background:${elementColor(site.element)}"></i><span>${site.element}${nextSup ? `<sup>${nextSup}</sup>` : ""}</span><span class="esi-caret" aria-hidden="true">▾</span>`;
      commitModel({ keepCamera: true, label: `Set charge ${formatTypeSymbol(site.element, nextQ)}` });
    });

    const actions = document.createElement("div");
    actions.className = "editor-site-actions";
    const dupBtn = document.createElement("button");
    dupBtn.type = "button";
    dupBtn.className = "icon-button esi-ghost-btn";
    dupBtn.title = "Duplicate site";
    dupBtn.setAttribute("aria-label", `Duplicate ${site.label}`);
    dupBtn.innerHTML = DUP_SVG;
    dupBtn.addEventListener("click", () => {
      const copy = {
        ...site,
        aniso: site.aniso ? { ...site.aniso } : null,
        label: nextLabelFor(site.element),
        x: String(Number((((parseFraction(site.x) || 0) + 0.1) % 1).toFixed(4))),
      };
      model.sites.splice(idx + 1, 0, copy);
      selectedSiteIdx = idx + 1;
      renderSiteTable();
      renderInspector();
      commitModel({ keepCamera: true, label: `Duplicate site ${site.label}` });
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-button delete-button esi-ghost-btn esi-delete";
    delBtn.title = "Remove site";
    delBtn.setAttribute("aria-label", `Remove ${site.label}`);
    delBtn.disabled = model.sites.length <= 1;
    delBtn.addEventListener("click", () => {
      if (model.sites.length <= 1) return;
      const removed = site.label;
      model.sites.splice(idx, 1);
      selectedSiteIdx = Math.min(idx, model.sites.length - 1);
      renderSiteTable();
      renderInspector();
      commitModel({ keepCamera: true, label: `Remove site ${removed}` });
    });
    actions.append(dupBtn, delBtn);
    const speciesGroup = document.createElement("div");
    speciesGroup.className = "esi-species";
    speciesGroup.append(elBtn, chSelect);

    const labelWell = document.createElement("label");
    labelWell.className = "esi-well esi-label-well";
    const labelPrefix = document.createElement("span");
    labelPrefix.className = "esi-prefix";
    labelPrefix.textContent = "Site";
    labelWell.append(labelPrefix, labelInput);

    head.append(speciesGroup, labelWell, actions);

    // Row 2: Fractional coordinates (inline-prefix wells) + dedicated tuner slot right below
    const coordHeader = document.createElement("div");
    coordHeader.className = "esi-subhead";
    coordHeader.innerHTML = `<span>Fractional coords</span><span class="esi-hint">Fractions ok: 1/3, 1/4</span>`;

    const coordsRow = document.createElement("div");
    coordsRow.className = "esi-coords";
    const tunerSlot = document.createElement("div");
    tunerSlot.className = "esi-tuner-slot";

    for (const axis of ["x", "y", "z"]) {
      const field = document.createElement("label");
      field.className = `esi-well esi-coord-field esi-field-${axis}`;
      const prefix = document.createElement("span");
      prefix.className = "esi-prefix";
      prefix.textContent = axis;
      const input = document.createElement("input");
      input.type = "text";
      input.value = String(site[axis] ?? "0");
      input.placeholder = "0";
      input.spellcheck = false;
      input.autocomplete = "off";
      input.setAttribute("aria-label", `${axis} fractional coordinate for ${site.label}`);

      input.addEventListener("focus", () => {
        tuner.open(tunerSlot, {
          badge: axis,
          title: `Move ${site.label} (${axis})`,
          getValue: () => {
            const v = parseFraction(site[axis]);
            return Number.isFinite(v) ? v : 0;
          },
          setValue: (v) => {
            site[axis] = String(Number(v.toFixed(4)));
            input.value = site[axis];
            patchSiteRow(idx);
          },
          step: 0.01,
          quantum: 0.001,
          maxRate: 0.35,
          input,
        });
      });
      input.addEventListener("change", () => {
        const raw = input.value.trim();
        const parsed = parseFraction(raw);
        if (!Number.isFinite(parsed)) {
          setStatus(`Invalid coordinate "${raw}" (use decimal or fraction like 1/3).`, true);
          input.value = String(site[axis]);
          return;
        }
        if (raw === String(site[axis])) return;
        site[axis] = raw;
        patchSiteRow(idx);
        commitModel({ keepCamera: true, label: `Move ${site.label} (${axis})` });
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); input.blur(); }
      });

      field.append(prefix, input);
      coordsRow.append(field);
    }

    // Row 3: Occupancy · Isotropic thermal parameter · Aniso toggle (synced to B/U unit)
    const thermalRow = document.createElement("div");
    thermalRow.className = "esi-thermal";

    const occField = document.createElement("label");
    occField.className = "esi-well";
    occField.innerHTML = `<span class="esi-prefix">Occ</span>`;
    const occInput = document.createElement("input");
    occInput.type = "number";
    occInput.step = "any";
    occInput.inputMode = "decimal";
    occInput.value = String(site.occ ?? 1);
    occInput.setAttribute("aria-label", `Occupancy for ${site.label}`);
    occInput.addEventListener("change", () => {
      const n = Number(occInput.value);
      if (!Number.isFinite(n) || n <= 0 || n > 1) {
        setStatus("Occupancy must be between 0 and 1.", true);
        occInput.value = String(site.occ);
        return;
      }
      if (n === site.occ) return;
      site.occ = n;
      patchSiteRow(idx);
      commitModel({ keepCamera: true, label: `Edit occupancy (${site.label})` });
    });
    occInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); occInput.blur(); }
    });
    occField.append(occInput);

    const adpField = document.createElement("label");
    adpField.className = `esi-well${site.aniso ? " is-overridden" : ""}`;
    adpField.title = site.aniso ? "Anisotropic tensor is active for this site" : "Isotropic displacement parameter (Å²)";
    adpField.innerHTML = `<span class="esi-prefix">${useUiso ? "U<sub>iso</sub>" : "B<sub>iso</sub>"}</span>`;
    const adpInput = document.createElement("input");
    adpInput.type = "number";
    adpInput.step = "any";
    adpInput.inputMode = "decimal";
    adpInput.value = String(
      useUiso
        ? Number(((site.bIso ?? 0.5) / EIGHT_PI_SQ).toFixed(5))
        : Number((site.bIso ?? 0.5).toFixed(4)),
    );
    adpInput.setAttribute("aria-label", `${useUiso ? "U_iso" : "B_iso"} for ${site.label}`);
    adpInput.addEventListener("change", () => {
      const n = Number(adpInput.value);
      const maxVal = useUiso ? 2 : 50;
      if (!Number.isFinite(n) || n < 0 || n > maxVal) {
        setStatus(`${useUiso ? "U_iso" : "B_iso"} must be between 0 and ${maxVal} Å².`, true);
        adpInput.value = String(
          useUiso ? Number((site.bIso / EIGHT_PI_SQ).toFixed(5)) : Number(site.bIso.toFixed(4)),
        );
        return;
      }
      const nextB = useUiso ? n * EIGHT_PI_SQ : n;
      if (Math.abs(nextB - site.bIso) < 1e-7) return;
      site.bIso = nextB;
      commitModel({ keepCamera: true, label: `Edit thermal parameter (${site.label})` });
    });
    adpInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); adpInput.blur(); }
    });
    adpField.append(adpInput);
    const adpUnit = document.createElement("span");
    adpUnit.className = "ps-unit";
    adpUnit.textContent = "Å²";
    adpField.append(adpUnit);

    const anisoBtn = document.createElement("button");
    anisoBtn.type = "button";
    anisoBtn.className = "secondary editor-aniso-toggle";
    anisoBtn.setAttribute("aria-pressed", String(Boolean(site.aniso)));
    anisoBtn.innerHTML = useUiso
      ? (site.aniso ? "U<sub>ij</sub> ✓" : "U<sub>ij</sub>")
      : (site.aniso ? "B<sub>ij</sub> ✓" : "B<sub>ij</sub>");
    anisoBtn.title = "Toggle 6-component anisotropic displacement tensor";
    anisoBtn.addEventListener("click", () => {
      if (site.aniso) {
        site.aniso = null;
      } else {
        const uIso = Number(((site.bIso ?? 0.5) / EIGHT_PI_SQ).toFixed(5));
        const diag = uIso > 0 ? uIso : 0.01;
        site.aniso = { u11: diag, u22: diag, u33: diag, u12: 0, u13: 0, u23: 0 };
      }
      patchSiteRow(idx);
      renderInspector();
      commitModel({ keepCamera: true, label: `${site.aniso ? "Enable" : "Disable"} anisotropic tensor (${site.label})` });
    });

    thermalRow.append(occField, adpField, anisoBtn);
    siteInspector.append(head, coordHeader, coordsRow, tunerSlot, thermalRow);

    // Optional Row 4: Compact 3×2 inline-prefix anisotropic tensor grid (U_ij or B_ij)
    if (site.aniso) {
      const anisoGrid = document.createElement("div");
      anisoGrid.className = "esi-aniso-grid";
      const sym = useUiso ? "U" : "B";
      const scale = useUiso ? 1 : EIGHT_PI_SQ;
      const digits = useUiso ? 5 : 3;
      for (const [k, sub] of [
        ["u11", "11"], ["u22", "22"], ["u33", "33"],
        ["u12", "12"], ["u13", "13"], ["u23", "23"],
      ]) {
        const well = document.createElement("label");
        well.className = `esi-well esi-aniso-well${k === "u11" || k === "u22" || k === "u33" ? " is-diag" : ""}`;
        well.innerHTML = `<span class="esi-prefix">${sym}<sub>${sub}</sub></span>`;
        const input = document.createElement("input");
        input.type = "number";
        input.step = "any";
        input.inputMode = "decimal";
        input.value = String(Number(((site.aniso[k] ?? 0) * scale).toFixed(digits)));
        input.setAttribute("aria-label", `${sym}${sub} for ${site.label}`);
        input.addEventListener("change", () => {
          const v = Number(input.value);
          if (!Number.isFinite(v)) {
            input.value = String(Number(((site.aniso[k] ?? 0) * scale).toFixed(digits)));
            return;
          }
          const uVal = v / scale;
          if ((k === "u11" || k === "u22" || k === "u33") && uVal <= 0) {
            setStatus(`Diagonal ${sym}₁₁, ${sym}₂₂, ${sym}₃₃ must be positive.`, true);
            input.value = String(Number(((site.aniso[k] ?? 0.01) * scale).toFixed(digits)));
            return;
          }
          site.aniso[k] = uVal;
          commitModel({ keepCamera: true, label: `Edit ${sym}${sub} (${site.label})` });
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); input.blur(); }
        });
        well.append(input);
        anisoGrid.append(well);
      }
      siteInspector.append(anisoGrid);
    }
  }

  function renderSites() {
    renderSiteTable();
    renderInspector();
  }

  function renderAll() {
    renderCell();
    renderSites();
    if (cifArea && activeTab === "cif") {
      cifArea.value = model ? generateCif({ ...model, adpMode }) : (getRawCif?.() ?? "");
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

  function commitModel({ keepCamera = true, label = "Edit structure", preview = false } = {}) {
    const err = validateModel(model);
    if (err) {
      setStatus(err, true);
      return;
    }
    const cif = generateCif({ ...model, adpMode });
    if (cifArea && activeTab === "cif") cifArea.value = cif;
    const filename = `${(model.title || "custom").replace(/[^A-Za-z0-9._-]+/g, "_")}.cif`;
    const startedAt = performance.now();
    applying = true;
    internalApply = true;
    if (!preview) setStatus("Updating structure…");
    onApplyCif(cif, filename, {
      keepCamera,
      label,
      preview,
      onResult: (errorMsg, atomCount) => {
        applying = false;
        internalApply = false;
        lastRoundtripMs = Math.max(10, performance.now() - startedAt);
        if (errorMsg) {
          setStatus(errorMsg, true);
        } else {
          setStatus(`${preview ? "Live" : "Applied"} · ${atomCount ?? "?"} atoms in cell`);
        }
        if (previewQueued) {
          previewQueued = false;
          schedulePreviewCommit();
        }
      },
    });
  }

  titleInput?.addEventListener("change", () => {
    if (!model) return;
    const next = titleInput.value.trim() || "Custom Structure";
    if (next === model.title) return;
    model.title = next;
    commitModel({ keepCamera: true, label: "Rename structure" });
  });
  titleInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); titleInput.blur(); }
  });

  // Cell parameters: change commit + rubberband tuner on focus
  for (const [key, input] of Object.entries(cellFields)) {
    if (!input) continue;
    const isAngle = key.length > 1;
    const badgeSym = { a: "a", b: "b", c: "c", alpha: "α", beta: "β", gamma: "γ" }[key] ?? key;
    input.addEventListener("focus", () => {
      if (!model || input.disabled || !cellGrid) return;
      tuner.open(cellGrid.parentElement, {
        badge: badgeSym,
        title: `Edit cell ${badgeSym} (${isAngle ? "°" : "Å"})`,
        getValue: () => Number(model.cell[key]) || (isAngle ? 90 : 5),
        setValue: (v) => {
          model.cell[key] = v;
          model.cell = enforceCellConstraints(model.cell, model.system);
          renderCell();
        },
        step: isAngle ? 0.5 : 0.05,
        quantum: isAngle ? 0.05 : 0.005,
        maxRate: isAngle ? 12 : 1.5,
        min: isAngle ? 15 : 0.5,
        max: isAngle ? 165 : 200,
        input,
      });
    });
    input.addEventListener("change", () => {
      if (!model) return;
      const val = Number(input.value);
      if (!Number.isFinite(val)) {
        renderCell();
        return;
      }
      model.cell[key] = val;
      model.cell = enforceCellConstraints(model.cell, model.system);
      renderCell();
      commitModel({ keepCamera: true, label: `Edit cell ${key}` });
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    });
  }

  $("editor-add-site")?.addEventListener("click", () => {
    if (!model) return;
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
    const label = nextLabelFor(defaultEl);
    const insertAt = Math.min(model.sites.length, selectedSiteIdx + 1);
    model.sites.splice(insertAt, 0, {
      label,
      element: defaultEl,
      charge: 0,
      x,
      y,
      z,
      occ: 1,
      bIso: 0.5,
      aniso: null,
    });
    selectedSiteIdx = insertAt;
    renderSiteTable();
    renderInspector();
    commitModel({ keepCamera: true, label: `Add site ${label}` });
  });

  function loadTemplate(id) {
    const tpl = STRUCTURE_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    const sg = spaceGroupByNumber(tpl.model.spaceGroupNumber) ?? SPACE_GROUPS[0];
    model = {
      title: tpl.model.title,
      spaceGroupNumber: sg.number,
      spaceGroupHm: sg.hm,
      system: sg.system,
      cell: enforceCellConstraints(tpl.model.cell, sg.system),
      sites: tpl.model.sites.map((s) => ({ charge: 0, aniso: null, ...s })),
    };
    selectedSiteIdx = 0;
    renderAll();
    commitModel({ keepCamera: false, label: `New ${tpl.name}` });
  }

  templateSelect?.addEventListener("change", () => {
    const id = templateSelect.value;
    if (!id) return;
    loadTemplate(id);
    templateSelect.value = "";
  });

  $("editor-apply-cif")?.addEventListener("click", () => {
    const text = cifArea?.value?.trim();
    if (!text) {
      setStatus("CIF text is empty.", true);
      return;
    }
    applying = true;
    setStatus("Applying CIF…");
    const filename = `${(model?.title || "custom").replace(/[^A-Za-z0-9._-]+/g, "_")}.cif`;
    onApplyCif(text + "\n", filename, {
      keepCamera: true,
      label: "Edit CIF",
      onResult: (errorMsg, atomCount) => {
        applying = false;
        if (errorMsg) {
          setStatus(errorMsg, true);
        } else {
          syncFromStructure(getStructure(), { force: true });
          setStatus(`Applied CIF · ${atomCount ?? "?"} atoms in cell`);
        }
      },
    });
  });

  $("editor-copy-cif")?.addEventListener("click", async () => {
    const text = activeTab === "cif" && cifArea?.value ? cifArea.value : (model ? generateCif({ ...model, adpMode }) : (getRawCif?.() ?? ""));
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied CIF to clipboard.");
    } catch {
      setStatus("Could not access clipboard.", true);
    }
  });

  exportBtn?.addEventListener("click", () => {
    const text = activeTab === "cif" && cifArea?.value ? cifArea.value : (model ? generateCif({ ...model, adpMode }) : (getRawCif?.() ?? ""));
    if (!text) return;
    const filename = `${(model?.title || "structure").replace(/[^A-Za-z0-9._-]+/g, "_")}.cif`;
    onDownloadCif(text, filename);
    setStatus(`Exported ${filename}`);
  });

  function syncFromStructure(structure, { force = false } = {}) {
    if (internalApply && !force) return;
    const extracted = extractEditableModel(structure, getRawCif?.() ?? "");
    if (!extracted) return;
    model = extracted;
    selectedSiteIdx = Math.max(0, Math.min(model.sites.length - 1, selectedSiteIdx));
    if (!force) {
      setStatus(`${structure.atoms?.length ?? 0} atoms in cell`);
    }
    renderAll();
  }

  function selectSiteByLabel(label, opts = {}) {
    if (!model || !model.sites.length) return;
    const idx = model.sites.findIndex((s) => s.label === label);
    if (idx >= 0) selectSite(idx, opts);
  }
  function openElementPickerByLabel(label) {
    if (!model || !model.sites.length) return;
    const idx = model.sites.findIndex((s) => s.label === label);
    if (idx >= 0) {
      selectSite(idx);
      openElementPickerFor(idx);
    }
  }

  switchTab("sites");

  return {
    syncFromStructure,
    loadTemplate,
    switchTab,
    selectSiteByLabel,
    openElementPickerByLabel,
    isEditing: () => applying,
  };
}
