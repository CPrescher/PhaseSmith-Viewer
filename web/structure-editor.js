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

// Rubberband velocity curve matching the bond-cutoff tuner:
// deadzone near center, ultra-fine cubic ramp for small nudges, faster at edges.
function rubberbandRate(normOffset, maxRate) {
  const mag = Math.abs(normOffset);
  if (mag < 0.08) return 0;
  const t = Math.min(1, (mag - 0.08) / 0.92);
  return Math.sign(normOffset) * maxRate * (0.04 * t + 0.96 * t * t * t);
}

// Reusable rubberband velocity tuner attached to any numeric/coordinate input.
function createRubberbandTuner({ onLive, onCommit }) {
  const wrap = document.createElement("div");
  wrap.className = "cutoff-tuner editor-tuner";
  wrap.hidden = true;

  const row = document.createElement("div");
  row.className = "tuner-row";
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

  const labelEl = document.createElement("span");
  labelEl.className = "editor-tuner-label";

  row.append(down, track, up, done);
  wrap.append(labelEl, row);

  let active = null; // { title, getValue, setValue, step, quantum, maxRate, min, max, input }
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
    labelEl.textContent = cfg.title;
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
  const root = $("tool-window-editor");
  if (!root) {
    return {
      syncFromStructure() {},
      loadTemplate() {},
      isEditing: () => false,
    };
  }

  const ptable = createPeriodicTablePicker();
  let model = null;
  let activeTab = "cell";
  let adpMode = "B_iso"; // "B_iso" | "U_iso"
  let applying = false;
  let internalApply = false;
  let previewTimer = 0;
  let lastPreviewAt = 0;
  let previewQueued = false;

  const titleInput = $("editor-title");
  const sgInput = $("editor-sg-search");
  const sgList = $("editor-sg-list");
  const sgBadge = $("editor-sg-system");
  const volumeOut = $("editor-volume");
  const sitesList = $("editor-sites-list");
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

  // Throttle (not debounce!) live preview updates so holding & dragging the
  // rubberband tuner continuously streams 3D + XRD updates while dragging.
  function schedulePreviewCommit() {
    if (applying) {
      previewQueued = true;
      return;
    }
    const elapsed = performance.now() - lastPreviewAt;
    if (elapsed >= 80) {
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
      }, 80 - elapsed);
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

  // Dismiss rubberband tuner when clicking outside the tuner and editor inputs
  document.addEventListener("pointerdown", (e) => {
    if (!tuner.isOpen()) return;
    if (tuner.el.contains(e.target)) return;
    if (e.target.closest?.(".editor-coord-field, .editor-cell-grid label")) return;
    tuner.close();
  }, true);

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
      renderSites();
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

  function renderSites() {
    if (!sitesList || !model) return;
    tuner.close();
    const useUiso = adpMode === "U_iso";
    const adpLabel = useUiso ? "U_iso" : "B_iso";
    const frag = document.createDocumentFragment();

    model.sites.forEach((site, idx) => {
      const card = document.createElement("div");
      card.className = "editor-site-card";

      const makeInputField = (caption, field, val, { type = "text", placeholder = "", aria = `${caption} for site ${idx + 1}` } = {}) => {
        const wrap = document.createElement("label");
        wrap.className = `editor-site-field editor-field-${field}`;
        const span = document.createElement("span");
        span.textContent = caption;
        const input = document.createElement("input");
        input.type = type;
        input.value = String(val ?? "");
        input.placeholder = placeholder;
        input.setAttribute("aria-label", aria);
        input.spellcheck = false;
        input.autocomplete = "off";
        if (type === "number") {
          input.step = "any";
          input.inputMode = "decimal";
        }
        const commitField = () => {
          const raw = input.value.trim();
          if (field === "label") {
            const clean = raw.replace(/\s+/g, "_") || nextLabelFor(site.element);
            if (clean === site.label) return;
            site.label = clean;
            input.value = clean;
          } else if (field === "occ") {
            const n = Number(raw);
            if (!Number.isFinite(n) || n <= 0 || n > 1) {
              setStatus("Occupancy must be between 0 and 1.", true);
              input.value = String(site.occ);
              return;
            }
            if (n === site.occ) return;
            site.occ = n;
          } else if (field === "adp") {
            const n = Number(raw);
            const maxVal = useUiso ? 2 : 50;
            if (!Number.isFinite(n) || n < 0 || n > maxVal) {
              setStatus(`${adpLabel} must be between 0 and ${maxVal} Å².`, true);
              const cur = useUiso ? Number((site.bIso / EIGHT_PI_SQ).toFixed(5)) : Number(site.bIso.toFixed(4));
              input.value = String(cur);
              return;
            }
            const nextB = useUiso ? n * EIGHT_PI_SQ : n;
            if (Math.abs(nextB - site.bIso) < 1e-7) return;
            site.bIso = nextB;
          }
          commitModel({ keepCamera: true, label: `Edit site ${site.label}` });
        };
        input.addEventListener("change", commitField);
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            input.blur();
          }
        });
        wrap.append(span, input);
        return wrap;
      };

      // Element picker button (opens Periodic Table)
      const elWrap = document.createElement("div");
      elWrap.className = "editor-site-field editor-field-element";
      const elCaption = document.createElement("span");
      elCaption.textContent = "El";
      const elBtn = document.createElement("button");
      elBtn.type = "button";
      elBtn.className = "editor-el-btn";
      elBtn.title = "Open periodic table to pick element & valid charge";
      elBtn.setAttribute("aria-label", `Pick element for ${site.label} (currently ${formatTypeSymbol(site.element, site.charge)})`);
      const elDot = document.createElement("i");
      elDot.className = "editor-el-dot";
      elDot.style.background = elementColor(site.element);
      const elText = document.createElement("span");
      elText.textContent = site.element;
      elBtn.append(elDot, elText);
      elBtn.addEventListener("click", () => {
        ptable.open({
          element: site.element,
          charge: site.charge ?? 0,
          onPick: (nextEl, nextCharge) => {
            const oldDefaultPrefix = site.label.startsWith(site.element) && /^\d+$/.test(site.label.slice(site.element.length));
            site.element = nextEl;
            const allowed = availableChargesFor(nextEl);
            site.charge = allowed.includes(nextCharge) ? nextCharge : 0;
            if (oldDefaultPrefix) site.label = nextLabelFor(nextEl);
            renderSites();
            commitModel({ keepCamera: true, label: `Set site ${site.label} (${formatTypeSymbol(nextEl, site.charge)})` });
          },
        });
      });
      elWrap.append(elCaption, elBtn);

      // Oxidation state / charge select (strictly filtered to available charges for this element)
      const chWrap = document.createElement("label");
      chWrap.className = "editor-site-field editor-field-charge";
      const chSpan = document.createElement("span");
      chSpan.textContent = "Chg";
      const chSelect = document.createElement("select");
      chSelect.setAttribute("aria-label", `Oxidation charge for ${site.label}`);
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
        commitModel({ keepCamera: true, label: `Set charge ${formatTypeSymbol(site.element, nextQ)}` });
      });
      chWrap.append(chSpan, chSelect);

      // Row 1: Site identity (Site | El | Chg | Duplicate / Delete)
      const row1 = document.createElement("div");
      row1.className = "editor-site-row1";
      row1.append(
        makeInputField("Site", "label", site.label),
        elWrap,
        chWrap,
      );

      const actions = document.createElement("div");
      actions.className = "editor-site-actions";
      const dupBtn = document.createElement("button");
      dupBtn.type = "button";
      dupBtn.className = "icon-button";
      dupBtn.title = "Duplicate site";
      dupBtn.setAttribute("aria-label", `Duplicate ${site.label}`);
      dupBtn.textContent = "⧉";
      dupBtn.addEventListener("click", () => {
        const copy = {
          ...site,
          aniso: site.aniso ? { ...site.aniso } : null,
          label: nextLabelFor(site.element),
          x: String(Number((((parseFraction(site.x) || 0) + 0.1) % 1).toFixed(4))),
        };
        model.sites.splice(idx + 1, 0, copy);
        renderSites();
        commitModel({ keepCamera: true, label: `Duplicate site ${site.label}` });
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-button delete-button";
      delBtn.title = "Remove site";
      delBtn.setAttribute("aria-label", `Remove ${site.label}`);
      delBtn.disabled = model.sites.length <= 1;
      delBtn.addEventListener("click", () => {
        if (model.sites.length <= 1) return;
        const removed = site.label;
        model.sites.splice(idx, 1);
        renderSites();
        commitModel({ keepCamera: true, label: `Remove site ${removed}` });
      });
      actions.append(dupBtn, delBtn);
      row1.append(actions);

      // Row 2: Fractional coordinates x / y / z (click any field to open rubberband tuner)
      const row2 = document.createElement("div");
      row2.className = "editor-site-row2";
      for (const axis of ["x", "y", "z"]) {
        const wrap = document.createElement("label");
        wrap.className = `editor-site-field editor-coord-field editor-field-${axis}`;
        const cap = document.createElement("span");
        cap.textContent = axis;
        const input = document.createElement("input");
        input.type = "text";
        input.value = String(site[axis] ?? "0");
        input.placeholder = "0";
        input.spellcheck = false;
        input.autocomplete = "off";
        input.setAttribute("aria-label", `${axis} fractional coordinate for ${site.label}`);

        const openCoordTuner = () => {
          tuner.open(card, {
            title: `${site.label} · ${axis} (rubberband nudge)`,
            getValue: () => {
              const v = parseFraction(site[axis]);
              return Number.isFinite(v) ? v : 0;
            },
            setValue: (v) => {
              site[axis] = String(Number(v.toFixed(4)));
              input.value = site[axis];
            },
            step: 0.01,
            quantum: 0.001,
            maxRate: 0.35,
            input,
          });
        };
        input.addEventListener("focus", openCoordTuner);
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
          commitModel({ keepCamera: true, label: `Move ${site.label} (${axis})` });
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            input.blur();
          }
        });
        wrap.append(cap, input);
        row2.append(wrap);
      }

      // Row 3: Occupancy, B_iso/U_iso, and Anisotropic U_ij toggle
      const adpDisplay = useUiso
        ? Number(((site.bIso ?? 0.5) / EIGHT_PI_SQ).toFixed(5))
        : Number((site.bIso ?? 0.5).toFixed(4));
      const row3 = document.createElement("div");
      row3.className = "editor-site-row3";
      const anisoWrap = document.createElement("div");
      anisoWrap.className = "editor-site-field editor-field-aniso-btn";
      const anisoCap = document.createElement("span");
      anisoCap.textContent = "Aniso";
      const anisoBtn = document.createElement("button");
      anisoBtn.type = "button";
      anisoBtn.className = "secondary editor-aniso-toggle";
      anisoBtn.setAttribute("aria-pressed", String(Boolean(site.aniso)));
      anisoBtn.innerHTML = site.aniso ? "U<sub>ij</sub> ✓" : "U<sub>ij</sub>";
      anisoBtn.title = "Toggle anisotropic displacement tensor (U11, U22, U33, U12, U13, U23)";
      anisoBtn.addEventListener("click", () => {
        if (site.aniso) {
          site.aniso = null;
        } else {
          const uIso = Number(((site.bIso ?? 0.5) / EIGHT_PI_SQ).toFixed(5));
          const diag = uIso > 0 ? uIso : 0.01;
          site.aniso = { u11: diag, u22: diag, u33: diag, u12: 0, u13: 0, u23: 0 };
        }
        renderSites();
        commitModel({ keepCamera: true, label: `${site.aniso ? "Enable" : "Disable"} anisotropic U_ij (${site.label})` });
      });
      anisoWrap.append(anisoCap, anisoBtn);

      row3.append(
        makeInputField("Occ", "occ", site.occ, { type: "number" }),
        makeInputField(adpLabel, "adp", adpDisplay, { type: "number" }),
        anisoWrap,
      );

      card.append(row1, row2, row3);

      // Optional Row 4: Anisotropic U_ij 6-component grid
      if (site.aniso) {
        const anisoGrid = document.createElement("div");
        anisoGrid.className = "editor-aniso-grid";
        for (const [k, label] of [
          ["u11", "U₁₁"], ["u22", "U₂₂"], ["u33", "U₃₃"],
          ["u12", "U₁₂"], ["u13", "U₁₃"], ["u23", "U₂₃"],
        ]) {
          const wrap = document.createElement("label");
          wrap.className = "editor-site-field editor-field-aniso";
          const cap = document.createElement("span");
          cap.textContent = label;
          const input = document.createElement("input");
          input.type = "number";
          input.step = "any";
          input.inputMode = "decimal";
          input.value = String(Number((site.aniso[k] ?? 0).toFixed(5)));
          input.setAttribute("aria-label", `${label} for ${site.label}`);
          input.addEventListener("change", () => {
            const v = Number(input.value);
            if (!Number.isFinite(v)) {
              input.value = String(site.aniso[k] ?? 0);
              return;
            }
            if ((k === "u11" || k === "u22" || k === "u33") && v <= 0) {
              setStatus("Diagonal U₁₁, U₂₂, U₃₃ must be positive.", true);
              input.value = String(site.aniso[k] ?? 0.01);
              return;
            }
            site.aniso[k] = v;
            commitModel({ keepCamera: true, label: `Edit ${label} (${site.label})` });
          });
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              input.blur();
            }
          });
          wrap.append(cap, input);
          anisoGrid.append(wrap);
        }
        card.append(anisoGrid);
      }

      frag.append(card);
    });
    sitesList.replaceChildren(frag);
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
    if (e.key === "Enter") {
      e.preventDefault();
      titleInput.blur();
    }
  });

  // Cell parameters: change commit + rubberband tuner on focus!
  for (const [key, input] of Object.entries(cellFields)) {
    if (!input) continue;
    const isAngle = key.length > 1;
    input.addEventListener("focus", () => {
      if (!model || input.disabled || !cellGrid) return;
      tuner.open(cellGrid.parentElement, {
        title: `Cell ${key} (${isAngle ? "°" : "Å"})`,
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
      if (e.key === "Enter") {
        e.preventDefault();
        input.blur();
      }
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
    model.sites.push({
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
    renderSites();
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
    if (!force) {
      setStatus(`${structure.atoms?.length ?? 0} atoms in cell`);
    }
    renderAll();
  }

  switchTab("cell");

  return {
    syncFromStructure,
    loadTemplate,
    isEditing: () => applying,
  };
}
