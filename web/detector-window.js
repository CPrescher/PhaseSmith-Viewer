import { saveBlob } from "./desktop.js";
import { enableTripletSelection, numericKeys } from "./numeric-input.js";
import { maxScatteringVector } from "./diffraction-engine.js";
import { circularDetector, rectangularDetector, readPoni, calibratedDetector } from "./detector-geometry.js";
import { formatMillerIndices, parseMillerIndices, matMul } from "./crystal-math.js";
import { detectorModel, zoneAxisMounting } from "./detector-model.js";
import { analysisCell } from "./structure-analysis.js";
import { describeViewDirection } from "./view-direction.js";
import { drawEwald, drawDetector } from "./detector-views.js";
import { saveDetectorPNG, saveDetectorSVG } from "./detector-export.js";
import { formatRadiationEnergy } from "./radiation.js";
import {
  dot3,
  identity,
  mountingMatrix,
  numbers,
  orientationExport,
  poniFrame,
  readMatrix,
  unitAxis,
  transpose,
} from "./detector-orientation.js";
import { cameraAxes, ewaldCamera } from "./ewald-camera.js";
import { focusLauncher, floatingDialog, isFrontDialog } from "./floating-dialog.js";

const millimeters = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);

const signedAngle = (degrees) => (degrees > 180 ? degrees - 360 : degrees);
const wrappedAngle = (degrees) => ((degrees % 360) + 360) % 360;
const dragSnapPixels = 5;

export function createDetectorWindow({
  host = document.getElementById("xrd-panel-detector"),
  radiation = null,
  getStructure,
  onExplain = () => {},
  onPeak = () => {},
  onActive = () => {},
  onMainView = () => {},
  onInspect3D = () => {},
  getMainRotation = () => identity,
}) {
  const $ = (id) => document.getElementById("detector-" + id);
  enableTripletSelection($("hkl"));
  const indexKeys = numericKeys($("hkl"), "(hkl)", true, { onDone: () => $("form").requestSubmit() });
  $("form").append(indexKeys);
  if ($("zone")) {
    enableTripletSelection($("zone"));
    $("zone-form")?.append(
      numericKeys($("zone"), "[uvw]", true, { onDone: () => $("zone-form").requestSubmit() }),
    );
  }
  for (const id of ["axis", "matrix"]) {
    const field = $(id);
    field.closest("label").after(numericKeys(field, id === "axis" ? "Scan axis" : "Matrix", true,
      { inputMode: "decimal", nativeEnter: true }));
  }
  const win = $("window") || host;
  const embedded = Boolean(host && win?.tagName !== "DIALOG");
  const opener = embedded ? null : document.getElementById("mode-detector");
  const show = embedded ? () => {} : floatingDialog(win, opener, $("head"), close);
  let active = false,
    dirty = false,
    lockingPoni = false;
  const isActive = () => (embedded ? active : Boolean(win?.open));
  const currentWavelength = () =>
    radiation ? radiation.wavelength : Number($("wavelength")?.value ?? 1.5406);
  const currentProbe = () => radiation?.probe ?? "xray";
  let edBeta = 0;
  let edTiltMode = "pad"; // "pad" | "sliders"
  let edDynamical = true;
  let savedNonElectronDistance = "100";
  let savedElectronDistance = "2500";
  let savedNonElectronMount = null; // { mounting, customMount, spindle, tilt }
  let restoringState = false;
  let edVelAlpha = 0,
    edVelBeta = 0,
    edRaf = 0,
    edLastTs = 0;
  const ED_MAX_RATE = 18; // deg/s at full deflection
  const edRateFromDeflection = (n) => {
    const a = Math.abs(n);
    if (a < 0.05) return 0;
    const scaled = (a - 0.05) / 0.95;
    return Math.sign(n) * scaled * scaled * ED_MAX_RATE;
  };
  function stopEdTiltLoop() {
    edVelAlpha = 0;
    edVelBeta = 0;
    if (edRaf) {
      cancelAnimationFrame(edRaf);
      edRaf = 0;
    }
    edLastTs = 0;
    if ($("ed-rate-alpha")) $("ed-rate-alpha").textContent = "0°/s";
    if ($("ed-rate-beta")) $("ed-rate-beta").textContent = "0°/s";
  }
  function startEdTiltLoop() {
    if (edRaf || (edVelAlpha === 0 && edVelBeta === 0)) return;
    edLastTs = performance.now();
    const tick = (now) => {
      if (!isActive() || !model || currentProbe() !== "electron" || (edVelAlpha === 0 && edVelBeta === 0)) {
        stopEdTiltLoop();
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - edLastTs) / 1000));
      edLastTs = now;
      if (dt > 0) {
        const wrapSigned = (deg) => {
          const w = ((deg + 180) % 360 + 360) % 360 - 180;
          return Number(w.toFixed(3));
        };
        rock = wrapSigned(signedAngle(rock) + edVelAlpha * dt);
        edBeta = wrapSigned(edBeta + edVelBeta * dt);
        model.setTilt(edBeta);
        message = "";
        render();
      }
      edRaf = requestAnimationFrame(tick);
    };
    edRaf = requestAnimationFrame(tick);
  }
  const currentTiltLimit = () => 180;
  const currentExcitationTol = () => {
    if (currentProbe() !== "electron") return 0;
    const val = Number($("relrod")?.value ?? 0.02);
    return Number.isFinite(val) ? Math.max(0.002, val) : 0.02;
  };
  const currentThicknessNm = () => {
    const val = Number($("thickness")?.value ?? 30);
    return Number.isFinite(val) && val >= 0 ? val : 30;
  };
  let panel = null,
    pendingCalibration = null,
    calibrationVersion = 0,
    previousGeometry, activeCalibration = null,
    restoredCamera = false;
  function syncEdControls() {
    const isElectron = currentProbe() === "electron";
    if (win) win.dataset.probe = currentProbe();
    const bar = $("ed-bar");
    if (bar) bar.hidden = !isElectron;
    const anglesWrap = $("angles");
    if (anglesWrap) anglesWrap.hidden = isElectron;
    const edTiltWrap = $("ed-tilt");
    if (edTiltWrap) edTiltWrap.hidden = !isElectron;
    const padWrap = $("ed-pad-wrap");
    const slidersWrap = $("ed-sliders-wrap");
    if (padWrap) padWrap.hidden = edTiltMode !== "pad";
    if (slidersWrap) slidersWrap.hidden = edTiltMode !== "sliders";
    $("ed-mode-pad")?.setAttribute("aria-pressed", String(edTiltMode === "pad"));
    $("ed-mode-sliders")?.setAttribute("aria-pressed", String(edTiltMode === "sliders"));
    $("ed-dynamical")?.setAttribute("aria-pressed", String(edDynamical));
    $("ed-kinematical")?.setAttribute("aria-pressed", String(!edDynamical));
    if (!isElectron) stopEdTiltLoop();
    const navRow = win.querySelector(".detector-navigation");
    if (navRow) navRow.hidden = isElectron;
    const stepBtns = win.querySelector(".detector-step-buttons");
    if (stepBtns) stepBtns.hidden = isElectron;
    const animWrap = $("animate")?.closest("label");
    if (animWrap) animWrap.hidden = isElectron;
    const ringWrap = $("ring")?.closest("label");
    if (ringWrap) ringWrap.hidden = isElectron;
    const syncRangeFill = (el) => {
      if (!el) return;
      const min = Number(el.min) || 0;
      const max = Number(el.max) || 100;
      const val = Number(el.value);
      const pct = max > min && Number.isFinite(val) ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
      el.style.setProperty("--fill", `${pct.toFixed(1)}%`);
    };
    const relrodEl = $("relrod");
    syncRangeFill(relrodEl);
    const relrodOut = $("relrod-value");
    const tolVal = Math.max(0.002, Number(relrodEl?.value ?? 0.02) || 0.02);
    if (relrodOut) relrodOut.textContent = `${tolVal.toFixed(3)} Å⁻¹`;
    relrodEl?.setAttribute("aria-valuetext", `${tolVal.toFixed(3)} inverse angstrom`);
    const thickEl = $("thickness");
    syncRangeFill(thickEl);
    const thickNm = Math.round(currentThicknessNm());
    const thickOut = $("thickness-value");
    if (thickOut) thickOut.textContent = `${thickNm} nm`;
    thickEl?.setAttribute("aria-valuetext", `${thickNm} nanometers`);
    syncViewCaption();
  }
  let lastDetectorProbe = currentProbe();
  let pendingProbeTransition = null;
  function syncRadiationNote() {
    const note = $("radiation-note");
    if (!note) return;
    const wl = Number(currentWavelength().toFixed(6));
    note.textContent = radiation?.locked
      ? `Wavelength λ = ${wl} Å (locked by PONI calibration)`
      : `Wavelength λ = ${wl} Å (set in the Diffraction radiation bar)`;
  }
  let animationFrame = 0,
    animationGoal = null;
  $("animate").checked = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  function stopStep() {
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    animationGoal = null;
    win.removeAttribute("aria-busy");
  }
  let model,
    rock = 0,
    azimuth = 0,
    spots = [],
    chosen = null,
    tracked = null,
    message = "";
  let snapRemainder = null,
    closedRotation = null;
  let mounting = identity,
    spindle = [0, 0, 1],
    customMount = false,
    imported = null,
    fileVersion = 0;
  const sphereCamera = ewaldCamera($("ewald"), () => {
    redrawSphere();
    syncMain();
  });
  function redrawSphere() {
    if (model)
      drawEwald(
        $("ewald"),
        model,
        rock,
        azimuth,
        spots,
        tracked,
        sphereCamera.view,
        Number($("point-size").value) / 100,
        select,
      );
  }
  function currentZoneAxisText() {
    if (!model) return "";
    const struct = getStructure();
    if (!struct) return "";
    try {
      const rot = model.orientation(rock, azimuth);
      const res = describeViewDirection(analysisCell(struct).basis, rot[0]);
      if (!res.approximate) return `[${formatMillerIndices(res.components)}]`;
      const norm = res.components;
      const gcd = (a, b) => (b ? gcd(b, a % b) : a);
      for (let n = 1; n <= 6; n++) {
        const cand = norm.map((v) => Math.round(v * n));
        if (cand.every((v) => v === 0) || cand.some((v) => Math.abs(v) > 9)) continue;
        if (cand.every((v, i) => Math.abs(v / n - norm[i]) <= 0.015)) {
          const d = cand.reduce((g, v) => gcd(g, Math.abs(v)), 0) || 1;
          return `≈ [${formatMillerIndices(cand.map((v) => v / d || 0))}]`;
        }
      }
      const fmtDec = (v) => {
        const r = Number(v.toFixed(2));
        if (Object.is(r, -0) || r === 0) return "0";
        return r < 0 ? [...String(-r)].map((ch) => (ch === "." ? "." : ch + "\u0305")).join("") : String(r);
      };
      return `≈ [${norm.map(fmtDec).join(" ")}]`;
    } catch {
      return "";
    }
  }
  function syncViewCaption() {
    const cap = $("view-caption");
    const edLegend = $("ed-legend");
    if (edLegend) {
      edLegend.hidden = Boolean(panel) || currentProbe() !== "electron" || !edDynamical;
    }
    if (!cap) return;
    if (panel) {
      cap.textContent = "File pixels · column right, row down · first center (0, 0)";
      return;
    }
    cap.textContent =
      currentProbe() === "electron"
        ? "Viewed from sample toward detector · Drag to tilt α / β"
        : "Viewed from sample toward detector";
  }
  function redrawDetector() {
    if (model)
      drawDetector($("image"), model.detector, spots, chosen, currentProbe() !== "electron" && $("ring").checked, select, {
        distance: model.distance,
        wavelength: model.wavelength,
        zoneAxis: currentProbe() === "electron" ? currentZoneAxisText() : "",
        dynamical: currentProbe() === "electron" && edDynamical,
      });
  }
  for (const button of win.querySelectorAll("[data-detector-view]")) {
    button.onclick = () => {
      win.querySelector(".detector-views").dataset.view = button.dataset.detectorView;
      for (const other of win.querySelectorAll("[data-detector-view]"))
        other.setAttribute("aria-pressed", String(other === button));
      redrawSphere();
      redrawDetector();
    };
  }
  function revealCrystal(on) {
    if (!$("reveal")) return;
    const outer = win.closest("#xrd-workspace") ?? win;
    const controlsTop = document.querySelector("#view-readout")?.getBoundingClientRect().top || document.querySelector(".view-bottom")?.getBoundingClientRect().top || innerHeight - 80;
    const bottomOffset = `${innerHeight - controlsTop + 12}px`;
    win.style.setProperty("--linked-bottom", bottomOffset);
    outer.style.setProperty("--linked-bottom", bottomOffset);
    delete win.dataset.linkedResized;
    win.classList.toggle("showing-crystal", on);
    if (outer !== win) outer.classList.toggle("showing-crystal", on);
    $("reveal").textContent = on ? "Show detector" : "Show crystal";
    $("reveal").setAttribute("aria-pressed", String(on));
    win.querySelector(".detector-body")?.scrollTo(0, 0);
  }
  if ($("reveal")) $("reveal").onclick = () => revealCrystal(!win.classList.contains("showing-crystal"));
  if ($("link")) {
    $("link").addEventListener("change", () => {
      if ($("reveal")) $("reveal").hidden = !$("link").checked;
      if (!$("link").checked) revealCrystal(false);
    });
  }
  const plotSize = new ResizeObserver(() => {
    if (isActive()) {
      redrawSphere();
      redrawDetector();
    }
  });
  plotSize.observe($("ewald"));
  plotSize.observe($("image"));
  function currentMainPose() {
    if (!model) return null;
    const axes = cameraAxes(sphereCamera.view);
    // Express the Ewald camera in crystal coordinates using the same rotated
    // Cartesian basis that projects the unit cell in the sphere.
    const basis = transpose(model.orientation(rock, azimuth));
    return {
      eye: basis.map((v) => dot3(v, axes.eye)),
      up: basis.map((v) => dot3(v, axes.up)),
      hkl: chosen?.point?.hkl ?? tracked?.hkl ?? null,
    };
  }
  if ($("inspect-3d")) {
    $("inspect-3d").onclick = () => {
      const hkl = chosen?.point?.hkl ?? tracked?.hkl ?? null;
      if (!model || !hkl) return;
      const pose = currentMainPose();
      if ($("link")) $("link").checked = false;
      if ($("reveal")) $("reveal").hidden = true;
      if (win.classList.contains("showing-crystal")) revealCrystal(false);
      onInspect3D(pose);
    };
  }
  function syncMain() {
    const linked = Boolean($("link")?.checked);
    const activeHkl = chosen?.point?.hkl ?? tracked?.hkl ?? null;
    if ($("reveal")) $("reveal").hidden = !linked;
    if ($("inspect-3d")) $("inspect-3d").disabled = !(isActive() && model && activeHkl);
    if (!linked && win.classList.contains("showing-crystal")) revealCrystal(false);
    if (!isActive() || !model || !linked) return onMainView(null);
    onMainView(currentMainPose());
  }
  function deactivate() {
    active = false;
    stopStep();
    stopEdTiltLoop();
    if ($("options")?.open) $("options").close();
    closedRotation = model && $("link")?.checked ? getMainRotation() : null;
    onMainView(null, true);
  }
  function close() {
    deactivate();
    if (!embedded) {
      win.close();
      opener?.setAttribute("aria-expanded", "false");
      if (opener) focusLauncher(opener);
    }
  }
  function select(spot) {
    chosen = spot;
    if (spot) {
      tracked = spot.point;
      const p = spot.point;
      $("spots").value = p.hkl.join(" ");
      const posText = panel
        ? "column " + spot.col.toFixed(2) + " · row " + spot.row.toFixed(2)
        : "y = " + millimeters(spot.y) + " mm · z = " + millimeters(spot.z) + " mm";
      if (spot.saedIntensity != null) {
        const sgVal = spot.signedExcitationError ?? spot.excitationError ?? 0;
        const sgStr = `${sgVal >= 0 ? "+" : "−"}${Math.abs(sgVal).toFixed(4)} Å⁻¹`;
        const incPct = Number((spot.saedIntensity * 100).toPrecision(3));
        const relPct = Number(((spot.relativeIntensity ?? 0) * 100).toPrecision(3));
        const dynPart = spot.doubleDiffraction
          ? " · Double diffraction (kinematically forbidden, |Fₑ|² = 0)"
          : ` · ξ_g = ${spot.xiNm != null ? Number(spot.xiNm.toPrecision(3)) + " nm" : "∞"} · |Fₑ|² = ${Number((spot.kinematicF2 ?? 0).toPrecision(4))} Å²`;
        $("detail").textContent =
          `2θ = ${p.twoTheta.toFixed(3)}° · d = ${(1 / p.length).toFixed(4)} Å · ${posText} · I = ${incPct}% inc (${relPct}% max) · s_g = ${sgStr}${dynPart}`;
      } else {
        $("detail").textContent =
          "2θ = " +
          p.twoTheta.toFixed(3) +
          "° · d = " +
          (1 / p.length).toFixed(4) +
          " Å · " +
          posText +
          " · |F|² = " +
          Number(p.intensity.toPrecision(4)) +
          " (" +
          Number((p.relativeIntensity * 100).toPrecision(3)) +
          "%)";
      }
      onPeak({ twoTheta: p.twoTheta, wavelength: model.wavelength });
      onActive(p.hkl, "detector", { twoTheta: p.twoTheta, d: 1 / p.length });
    } else {
      $("detail").textContent = "";
      onPeak(null);
    }
    $("explain").disabled = !spot;
    redrawSphere();
    syncMain();
    redrawDetector();
  }
  function render(prefer = null, snapped = false) {
    const isElectron = currentProbe() === "electron";
    spots = model.spots(rock, azimuth);
    const signed = signedAngle(rock);
    const signedPhi = azimuth >= -180 && azimuth <= 180 ? azimuth : signedAngle(wrappedAngle(azimuth));
    $("omega").value = signed;
    $("set-angle").value = Number(signed.toFixed(6));
    $("azimuth").value = signedPhi;
    $("omega-value").textContent = signed.toFixed(2) + "°";
    $("omega").setAttribute("aria-valuetext", signed.toFixed(2) + " degrees");
    $("azimuth-value").textContent = signedPhi.toFixed(2) + "°";
    $("azimuth").setAttribute("aria-valuetext", signedPhi.toFixed(2) + " degrees");
    if (isElectron) {
      const alphaEl = $("ed-alpha");
      if (alphaEl && document.activeElement !== alphaEl) alphaEl.value = signed.toFixed(2);
      const betaEl = $("ed-beta");
      if (betaEl && document.activeElement !== betaEl) betaEl.value = edBeta.toFixed(2);
      const phiEl = $("ed-phi");
      if (phiEl && document.activeElement !== phiEl) phiEl.value = signedPhi.toFixed(2);
      const phiSlider = $("ed-phi-slider");
      if (phiSlider) {
        phiSlider.value = String(signedPhi);
        phiSlider.setAttribute("aria-valuetext", signedPhi.toFixed(1) + " degrees");
      }
    }
    $("spots").replaceChildren(
      ...spots.map(({ point: p }) => new Option("(" + formatMillerIndices(p.hkl) + ")", p.hkl.join(" "))),
    );
    $("spots").disabled = !spots.length;
    const sameHkl = (a, b) => Array.isArray(a) && Array.isArray(b) && a.every((v, i) => v === b[i]);
    const selected =
      spots.find((s) => s.point === prefer || sameHkl(s.point.hkl, prefer?.hkl)) ??
      (model.excitationTol > 0 ? null : spots[0] ?? null);
    const saedSuffix =
      isElectron && model.excitationTol > 0
        ? edDynamical
          ? ` · Dynamical Bloch-wave (${model.lastSaedMeta?.coupledBeams ?? 0} coupled beams, t = ${Math.round(model.thicknessNm)} nm).`
          : ` · Kinematical thin-foil sinc² (t = ${Math.round(model.thicknessNm)} nm).`
        : ".";
    $("status").textContent =
      message ||
      (spots.length
        ? (snapped ? "Snapped · " : "") +
          spots.length +
          (spots.length === 1 ? " spot" : " spots") +
          " on the detector" +
          saedSuffix
        : isElectron
        ? "No spots within the active relrod cutoff at this tilt."
        : "No spots at this angle. Marks on the rotation slider show observable reflections.");
    const matchedPrefer = selected && prefer && (selected.point === prefer || sameHkl(selected.point.hkl, prefer.hkl));
    select(message && prefer && !matchedPrefer ? null : selected);
    if (!chosen) $("spots").selectedIndex = -1;
  }
  function geometry() {
    if (panel) return panel;
    if ($("outline").value === "rectangle")
      return rectangularDetector(
        Number($("width").value),
        Number($("height").value),
        Number($("distance").value),
      );
    return circularDetector(Number($("diameter").value));
  }
  function showDimensions() {
    const rectangle = $("outline").value === "rectangle";
    $("circle-field").hidden = Boolean(panel) || rectangle;
    $("width-field").hidden = $("height-field").hidden = Boolean(panel) || !rectangle;
    $("panel-field").hidden = !panel;
  }
  function configure(hkl, mount = customMount || panel ? 0 : undefined) {
    syncEdControls();
    adoptModel(
      detectorModel(
        getStructure(),
        currentWavelength(),
        Number($("distance").value),
        hkl,
        mount,
        mounting,
        spindle,
        geometry(),
        currentProbe(),
        currentExcitationTol(),
        { dynamical: edDynamical, thicknessNm: currentThicknessNm() },
      ),
    );
  }
  function adoptModel(prepared) {
    stopStep();
    model = prepared;
    $("size").textContent = model.detector.caption;
    showDimensions();
    $("geometry-error").textContent = "";
    if (panel)
      $("panel-size").value = Number(panel.width.toFixed(3)) + " × " + Number(panel.height.toFixed(3));
    $("image").setAttribute(
      "aria-label",
      panel
        ? "Predicted diffraction spots in calibrated image pixel coordinates"
        : "Diffraction spots viewed from the sample toward the detector",
    );
    syncViewCaption();
    $("axis-caption").textContent =
      currentProbe() === "electron"
        ? "Tilts +α (Z), +β (Y) & beam φ (X)"
        : "+ω axis · " +
          ((Math.acos(Math.max(-1, Math.min(1, model.axis[0]))) * 180) / Math.PI).toFixed(1) +
          "° to beam";
    $("save").disabled = $("save-svg").disabled = false;
    $("save-error").textContent = "";
    tracked = model.requested;
    $("omega").disabled = $("azimuth").disabled = false;
    updateCrossings();
  }
  function updateCrossings() {
    model.setAzimuth(azimuth);
    const limits = model.observedLimits;
    const coverage = limits
      ? "Full rotation · " + limits.map((n, i) => "max |" + "hkl"[i] + "| = " + n).join(", ")
      : "No allowed reflections reach this detector in the scan";
    const limitNote = model.resolutionCapped && model.dMin
      ? ` (capped at d ≥ ${model.dMin.toFixed(2)} Å)`
      : model.probe === "xray" && model.gMax > 2 * maxScatteringVector
      ? " (form-factor limit)"
      : "";
    $("scope").textContent = model.searchOnly
      ? "Single-reflection search. Increase the wavelength or detector distance to scan the full detector."
      : model.probe === "electron"
      ? coverage +
        " · 2θ coverage to " +
        model.maxAngle.toFixed(2) +
        "°" +
        limitNote +
        (edDynamical
          ? " · Lobato–Van Dyck (2014) electron factors. Dashed halo marks dynamical double diffraction."
          : " · Lobato–Van Dyck (2014) electron factors · kinematical thin-foil sinc²(π t s_g) model.")
      : coverage +
        " · 2θ coverage to " +
        model.maxAngle.toFixed(1) +
        "°" +
        limitNote +
        " · mounting tilt " +
        model.tilt.toFixed(1) +
        "°. Point area follows log-scaled PhaseSmith |F|² (100% = strongest in this search).";
    const crossingsEl = $("crossings");
    if (model.excitationTol > 0) {
      crossingsEl.replaceChildren();
    } else {
      const marks = document.createElementNS("http://www.w3.org/2000/svg", "path");
      marks.setAttribute(
        "d",
        model.stops.map((e) => "M" + (signedAngle(e.angle) + 180).toFixed(3) + " 0v5").join(""),
      );
      crossingsEl.replaceChildren(marks);
    }
    updateWedge();
    $("prev").disabled = $("next").disabled = !model.stops.length;
  }
  function scanWedge() {
    return model.wedge($("from").valueAsNumber, $("to").valueAsNumber,
      $("cone").value === "" ? null : $("cone").valueAsNumber, azimuth);
  }
  function updateWedge() {
    if (!$("wedge").open) return;
    $("coverage-csv").disabled = true;
    try {
      if (!model || model.searchOnly) throw Error("A full detector search is required for wedge coverage.");
      const {events, continuous} = scanWedge();
      const unique = new Set(events.map(e => e.point.hkl.join()));
      $("coverage").textContent = unique.size + " distinct reflections · " + events.length + " crossings of the Ewald sphere in this rotation range" +
        (continuous ? ". " + continuous + " continuously excited indices excluded from the discrete count." : ".");
      $("coverage-csv").disabled = !events.length;
    } catch (error) { $("coverage").textContent = error.message; }
  }
  for (const id of ["from","to","cone"]) $(id).oninput = updateWedge;
  $("wedge").ontoggle = updateWedge;
  $("coverage-csv").onclick = async () => {
    try {
      // scanWedge() returns { events, continuous }; only discrete crossings are rows.
      const { events } = scanWedge();
      const rows = ["h,k,l,omega_deg,two_theta_deg,d_A,F_squared"];
      for (const { point, omega } of events)
        rows.push([...point.hkl, omega, point.twoTheta, 1 / point.length, point.intensity].join(","));
      await saveBlob(new Blob([rows.join("\n")], { type: "text/csv" }), "phasesmith-rotation-wedge.csv");
    } catch (error) { $("coverage").textContent = error.message; }
  };
  if ($("project")) $("project").onclick = () => document.getElementById("project-save").click();
  function align(fitFromExplorer = false) {
    const hkl = parseMillerIndices($("hkl").value);
    const isElectron = currentProbe() === "electron";
    configure(hkl, isElectron ? edBeta : undefined);
    let p = model.requested;
    message = "";
    // A handoff promises to show the requested spot. Fit a forward ray on
    // the circular sensor, while keeping manual detector settings explicit.
    const rectangle = !panel && model.detector.width !== undefined;
    const fitRadius = rectangle
      ? Math.min(model.detector.width, model.detector.height) / 2
      : model.detector.radius;
    if (
      !panel &&
      fitFromExplorer &&
      Number.isFinite(p.radius) &&
      p.radius > fitRadius &&
      !(isElectron && model.spots(rock, azimuth).some((s) => s.point.hkl.every((v, i) => v === hkl[i]))) &&
      !(p.continuous ? model.hit(p, rock, azimuth) : p.angles.some((angle) => model.hit(p, angle, azimuth)))
    ) {
      const distance = Math.floor((1000 * model.distance * 0.9 * fitRadius) / p.radius) / 1000;
      if (distance >= 0.001) {
        $("distance").value = distance;
        configure(hkl, isElectron ? edBeta : undefined);
        p = model.requested;
        message = "Detector distance adjusted to " + distance + " mm to show this reflection.";
      }
    }
    if (p.twoTheta === null) message = "Beyond the Bragg limit at this wavelength.";
    else if (isElectron && !model.searchOnly) {
      const matchHkl = (s) => s.point.hkl.every((v, i) => v === hkl[i]);
      let activeSpot = model.spots(rock, azimuth).find(matchHkl);
      if (!activeSpot) {
        if (!panel && p.twoTheta >= 90) message = "The diffracted ray does not reach a forward detector.";
        else if (!panel && p.radius > model.detector.radius)
          message =
            "This reflection lands " +
            p.radius.toFixed(1) +
            " mm from the center, outside the detector. Reduce the camera length.";
        else if (p.angles.length) {
          rock = p.angles.find((angle) => model.hit(p, angle, azimuth)) ?? p.angles[0];
          activeSpot = model.spots(rock, azimuth).find(matchHkl);
          if (!activeSpot)
            message = edDynamical
              ? "This reflection is kinematically extinguished and has zero dynamical intensity at this orientation."
              : "This reflection is kinematically extinguished (|Fₑ|² = 0). Switch to Dynamical to check for double diffraction.";
        } else {
          message =
            "This reflection lies outside the active relrod cutoff at this zone axis. Align a zone axis containing (" +
            formatMillerIndices(hkl) +
            ") or tilt α / β.";
        }
      }
      if (activeSpot) p = activeSpot.point;
    } else {
      rock = p.angles.find((angle) => model.hit(p, angle, azimuth)) ?? p.angles[0] ?? rock;
      if ((panel || rectangle) && (p.continuous || p.angles.length) && !model.hit(p, rock, azimuth))
        message = "This reflection misses the detector panel at this beam rotation.";
      else if (!panel && p.twoTheta >= 90) message = "The diffracted ray does not reach a forward detector.";
      else if (!panel && p.radius > model.detector.radius)
        message =
          "This reflection lands " +
          p.radius.toFixed(1) +
          " mm from the center, outside the detector. Reduce the distance.";
      else if (currentProbe() === "xray" && p.length > 2 * maxScatteringVector)
        message = "This reflection is outside the X-ray form-factor range.";
      else if (!p.angles.length && !p.continuous)
        message = "This reflection has no crossing about the selected scan axis.";
      else if (!model.intensity(p))
        message =
          "The reciprocal point is on the sphere, but the structure factor cancels. No spot for this reflection.";
    }
    render(p);
    $("hkl").value = hkl.join(" ");
  }
  function next(direction = 1, animate = false) {
    const event = model.next(animationGoal?.angle ?? rock, direction);
    stopStep();
    tracked = null;
    message = event ? "" : "No observable crossings in this scan.";
    if (!event || !animate || !$("animate").checked) {
      if (event) rock = event.angle;
      return render(event?.point);
    }
    const start = rock,
      delta = direction * wrappedAngle(direction * (event.angle - start));
    const duration = Math.min(550, 230 + Math.abs(delta) * 3);
    const began = performance.now();
    animationGoal = event;
    win.setAttribute("aria-busy", "true");
    function frame(now) {
      const t = Math.max(0, Math.min(1, (now - began) / duration));
      if (t >= 1) {
        stopStep();
        rock = event.angle;
        render(event.point);
      } else {
        rock = wrappedAngle(start + delta * t * t * (3 - 2 * t));
        tracked = event.point;
        render();
        animationFrame = requestAnimationFrame(frame);
      }
    }
    animationFrame = requestAnimationFrame(frame);
  }
  $("animate").onchange = () => {
    if (animationGoal && !$("animate").checked) {
      const goal = animationGoal;
      stopStep();
      rock = goal.angle;
      render(goal.point);
    }
  };
  function safely(action, cancelStep = true) {
    if (cancelStep) stopStep();
    try {
      action();
    } catch (error) {
      model = null;
      syncMain();
      $("crossings").replaceChildren();
      spots = [];
      chosen = null;
      $("status").textContent = error.message;
      if ($("options")?.open) $("geometry-error").textContent = error.message;
      // Guard every lookup: this recovery path must never throw itself.
      for (const id of ["prev", "next", "explain", "omega", "azimuth", "spots", "save", "save-svg"])
        if ($(id)) $(id).disabled = true;
      for (const id of [
        "size",
        "axis-caption",
        "sample",
        "scope",
        "ewald",
        "image",
        "spots",
        "detail",
        "omega-value",
        "azimuth-value",
      ])
        $(id)?.replaceChildren();
      onPeak(null);
    }
  }
  function activate(handoff = null) {
    const startingView = !isActive() || !model;
    active = true;
    syncRadiationNote();
    if (!embedded && !win.open) show();
    safely(() => {
      const resume = startingView && model && closedRotation && $("link")?.checked;
      const keepRestoredCamera = restoredCamera;
      restoredCamera = false;
      const previous = closedRotation;
      closedRotation = null;
      if (startingView && !resume && !keepRestoredCamera) sphereCamera.reset();
      if (resume) {
        const current = getMainRotation();
        if (current.some((row, i) => row.some((v, j) => Math.abs(v - previous[i][j]) > 1e-10)))
          api.rotateSpecimen(current, 0);
      }
      if (handoff?.hkl && handoff.align === true) {
        $("hkl").value = handoff.hkl.join(" ");
        if (!panel && !radiation && $("wavelength") && handoff.wavelength !== undefined) {
          $("wavelength").value = String(handoff.wavelength);
        }
        dirty = false;
        align(true);
      } else if (!model) {
        dirty = false;
        if (currentProbe() === "electron") {
          const distEl = $("distance");
          if (!panel && distEl && Number(distEl.value) < 500) {
            savedNonElectronDistance = distEl.value || "100";
            distEl.value = savedElectronDistance;
          }
          const struct = getStructure();
          if (struct) {
            const uvw = parseMillerIndices($("zone")?.value || "1 0 0");
            mounting = zoneAxisMounting(analysisCell(struct).basis, uvw);
            customMount = true;
            rock = 0;
            azimuth = 0;
            edBeta = 0;
          }
          configure(null, 0);
          render();
        } else {
          configure(null);
          next();
        }
      } else if (dirty) {
        dirty = false;
        const transition = pendingProbeTransition;
        pendingProbeTransition = null;
        if (transition === "to-electron") {
          const struct = getStructure();
          if (struct) {
            const uvw = parseMillerIndices($("zone")?.value || "1 0 0");
            mounting = zoneAxisMounting(analysisCell(struct).basis, uvw);
            customMount = true;
            rock = 0;
            azimuth = 0;
            edBeta = 0;
          }
          configure(null, 0);
          tracked = null;
          message = "";
          render(null);
        } else if (transition === "from-electron") {
          const restoredTilt = savedNonElectronMount?.tilt ?? 0;
          savedNonElectronMount = null;
          edBeta = 0;
          configure(model?.requested?.hkl ?? null, restoredTilt);
          tracked = null;
          message = "";
          render(chosen?.point);
        } else if (currentProbe() === "electron") {
          configure(null, edBeta);
          render(chosen?.point);
        } else {
          configure(model?.requested?.hkl ?? null, model?.tilt ?? 0);
          render(chosen?.point);
        }
      } else {
        redrawSphere();
        redrawDetector();
        syncMain();
      }
    });
  }
  function open(hkl, wavelength) {
    if (wavelength !== undefined && radiation && !radiation.locked) {
      try { radiation.set({ wavelength }); } catch { /* keep current */ }
    }
    activate(hkl ? { hkl, wavelength, align: true } : null);
  }
  radiation?.subscribe(() => {
    syncRadiationNote();
    syncEdControls();
    const nextProbe = currentProbe();
    let switchedToElectron = false;
    if (!panel && !restoringState && nextProbe !== lastDetectorProbe) {
      const distEl = $("distance");
      if (distEl) {
        if (nextProbe === "electron") {
          if (Number(distEl.value) > 0) savedNonElectronDistance = distEl.value;
          distEl.value = savedElectronDistance;
        } else if (lastDetectorProbe === "electron") {
          if (Number(distEl.value) > 0) savedElectronDistance = distEl.value;
          distEl.value = savedNonElectronDistance;
        }
      }
      switchedToElectron = nextProbe === "electron";
      if (switchedToElectron) {
        savedNonElectronMount = {
          mounting: mounting.map((r) => [...r]),
          customMount,
          spindle: [...spindle],
          tilt: model?.tilt ?? 0,
        };
        pendingProbeTransition = "to-electron";
      } else if (lastDetectorProbe === "electron") {
        if (savedNonElectronMount) {
          mounting = savedNonElectronMount.mounting.map((r) => [...r]);
          customMount = savedNonElectronMount.customMount;
          spindle = [...savedNonElectronMount.spindle];
        } else {
          mounting = identity;
          customMount = false;
          spindle = [0, 0, 1];
        }
        pendingProbeTransition = "from-electron";
      }
      lastDetectorProbe = nextProbe;
    }
    if (lockingPoni || restoringState) return;
    if (isActive() && model) {
      pendingProbeTransition = null;
      safely(() => {
        if (switchedToElectron) {
          const struct = getStructure();
          if (struct) {
            const uvw = parseMillerIndices($("zone")?.value || "1 0 0");
            mounting = zoneAxisMounting(analysisCell(struct).basis, uvw);
            customMount = true;
            rock = 0;
            azimuth = 0;
            edBeta = 0;
          }
          configure(null, 0);
        } else if (nextProbe === "electron") {
          configure(null, edBeta);
        } else {
          const restoredTilt = savedNonElectronMount?.tilt ?? 0;
          savedNonElectronMount = null;
          edBeta = 0;
          configure(model?.requested?.hkl ?? null, restoredTilt);
        }
        tracked = null;
        message = "";
        render(switchedToElectron ? null : chosen?.point);
      });
    } else if (model) {
      dirty = true;
    }
  });
  syncRadiationNote();
  if (opener) opener.onclick = () => win.open ? (isFrontDialog(win) ? close() : show()) : open();
  if ($("close")) $("close").onclick = close;
  let optionsParentLayout = null;
  const showOptions = floatingDialog($("options"), $("open-options"), $("options").querySelector("header"), () => $("options").close());
  $("open-options").onclick = () => {
    if ($("options").open) return $("options").close();
    const outer = win.closest("#xrd-workspace") ?? win;
    const placeAutomatically = $("options").dataset.userMoved !== "true";
    showOptions();
    if (placeAutomatically && innerWidth >= 1000) {
      // Keep most of the live detector visible while its geometry is edited.
      const rect = outer.getBoundingClientRect(), right = rect.right + 12;
      const limit = document.getElementById("tool-rail").getBoundingClientRect().left - 8;
      const rightSpace = limit - right, leftSpace = rect.left - 20;
      const space = Math.max(rightSpace, leftSpace);
      if (space >= 300) {
        const width = Math.min(420, space);
        $("options").style.width = width + "px";
        $("options").style.left = (rightSpace >= leftSpace ? right : rect.left - width - 12) + "px";
      } else $("options").style.left = "8px";
      $("options").style.top = Math.max(8, rect.top) + "px";
    } else if (placeAutomatically && innerWidth >= 740 && innerHeight > 500) {
      // Temporarily narrow the tablet inspector so both windows, including
      // the diagram tabs and both headers, remain usable side by side.
      const limit = document.getElementById("tool-rail").getBoundingClientRect().left - 12;
      const width = Math.min(360, limit - 324);
      optionsParentLayout = { outer, left: outer.style.left, width: outer.style.width, minWidth: outer.style.minWidth, temporaryWidth: width, viewport: innerWidth };
      outer.style.left = "12px";
      outer.style.minWidth = width + "px";
      outer.style.width = width + "px";
      $("options").style.width = "300px";
      $("options").style.left = (width + 24) + "px";
      $("options").style.top = outer.getBoundingClientRect().top + "px";
    } else if (placeAutomatically) {
      $("options").style.left = "8px";
      $("options").style.top = "8px";
    }
  };
  $("options-done").onclick = () => $("options").close();
  $("options").onclose = () => {
    if (optionsParentLayout) {
      const prior = optionsParentLayout;
      const target = prior.outer ?? win;
      // Respect a subsequent manual drag/resize, or a screen-size change.
      if (innerWidth === prior.viewport && target.style.left === "12px" && target.style.width === prior.temporaryWidth + "px") {
        target.style.left = prior.left;
        target.style.width = prior.width;
        target.style.minWidth = prior.minWidth ?? "";
      }
      optionsParentLayout = null;
    }
    if (isActive()) $("open-options").focus({ preventScroll: true });
  };
  $("form").onsubmit = (event) => {
    event.preventDefault();
    safely(align);
  };
  for (const id of ["wavelength", "distance", "diameter", "outline", "width", "height"]) {
    if (!$(id)) continue;
    $(id).onchange = () =>
      safely(() => {
        showDimensions();
        const mount = model?.tilt ?? 0;
        configure(model?.requested?.hkl ?? null, mount);
        tracked = null;
        message = "";
        render();
      });
  }
  $("prev").onclick = () => safely(() => next(-1, true), false);
  $("next").onclick = () => safely(() => next(1, true), false);
  const slider = $("omega");
  let lastSliderAngle = null;
  function scrubTo(raw) {
    safely(() => {
      if (model.excitationTol > 0) {
        lastSliderAngle = raw;
        tracked = null;
        message = "";
        rock = raw;
        render();
        return;
      }
      const limit = currentTiltLimit();
      const tolerance = Math.min(8, (2 * limit * 4) / Math.max(1, slider.clientWidth - 16));
      const event = model.scrub(lastSliderAngle ?? rock, raw, tolerance);
      lastSliderAngle = raw;
      tracked = null;
      message = "";
      rock = event ? (event.angle === 180 && raw < 0 ? -180 : event.angle) : raw;
      render(event?.point);
    });
  }
  // Use the same eight-pixel insets as the crossing marks, including on
  // touch browsers whose native range track has different end padding.
  function pointerAngle(e) {
    const rect = slider.getBoundingClientRect();
    const limit = currentTiltLimit();
    const t = Math.max(0, Math.min(1, (e.clientX - rect.left - 8) / Math.max(1, rect.width - 16)));
    return -limit + 2 * limit * t;
  }
  slider.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    slider.focus({ preventScroll: true });
    slider.setPointerCapture(e.pointerId);
    lastSliderAngle = rock;
    scrubTo(pointerAngle(e));
  };
  slider.onpointermove = (e) => {
    if (slider.hasPointerCapture(e.pointerId)) scrubTo(pointerAngle(e));
  };
  slider.onlostpointercapture = () => {
    lastSliderAngle = null;
  };
  slider.oninput = () => scrubTo(Number(slider.value));
  $("omega").onkeydown = (e) => {
    const limit = currentTiltLimit();
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      safely(() => {
        lastSliderAngle = null;
        tracked = null;
        message = "";
        rock = e.key === "Home" ? -limit : limit;
        render();
      });
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    lastSliderAngle = null;
    const dir = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1;
    if (model?.excitationTol > 0) {
      safely(() => {
        rock = Math.max(-limit, Math.min(limit, Number((signedAngle(rock) + dir * 0.1).toFixed(2))));
        message = "";
        render();
      });
      return;
    }
    safely(() => next(dir, true), false);
  };
  $("azimuth").oninput = () =>
    safely(() => {
      azimuth = Number($("azimuth").value);
      if (model.detector.project) updateCrossings();
      message = "";
      render(chosen?.point);
    });
  function resetMountForm() {
    mounting = identity;
    spindle = [0, 0, 1];
    customMount = false;
    imported = null;
    fileVersion++;
    $("mount-form").reset();
    $("frame").querySelector('option[value="file"]')?.remove();
    $("candidate").replaceChildren();
    $("candidate-field").hidden = true;
    $("mount-status").textContent = "";
  }
  function populateCandidate() {
    const candidate = imported.candidates[$("candidate").selectedIndex];
    $("matrix").value = candidate.matrix.map((row) => row.join(" ")).join("\n");
    $("convention").value = candidate.type;
  }
  $("orientation-file").onchange = async (event) => {
    const version = ++fileVersion;
    const file = event.target.files[0];
    if (!file) return;
    try {
      const data = orientationExport(JSON.parse(await file.text()));
      if (version !== fileVersion) return;
      imported = data;
      $("candidate").replaceChildren(...data.candidates.map((entry, i) => new Option(entry.name, String(i))));
      $("candidate-field").hidden = data.candidates.length < 2;
      $("frame").querySelector('option[value="file"]')?.remove();
      if (data.frame) {
        $("frame").add(new Option("From file · beam and spindle", "file"));
        $("frame").value = "file";
        $("axis").value = data.axis.map((v) => Number(v.toPrecision(12))).join(" ");
      }
      $("set-angle").value = 0;
      populateCandidate();
      $("mount-status").textContent =
        "Loaded " +
        file.name +
        (data.frame
          ? ". Apply orientation to use this mounting."
          : ". Choose the matrix frame and scan axis, then apply.");
    } catch (error) {
      if (version === fileVersion) $("mount-status").textContent = error.message;
    }
  };
  $("candidate").onchange = populateCandidate;
  $("mount-form").onsubmit = (e) => {
    e.preventDefault();
    try {
      const frame =
        $("frame").value === "file" ? imported.frame : $("frame").value === "poni" ? poniFrame : identity;
      const nextMount = mountingMatrix(
        readMatrix($("matrix").value),
        $("convention").value,
        frame,
        getStructure().basis,
      );
      const nextAxis = unitAxis(numbers($("axis").value));
      const angle = Number($("set-angle").value);
      if (!Number.isFinite(angle)) throw Error("Enter a finite rotation angle.");
      // Prepare the scan before committing edited geometry.
      const prepared = detectorModel(
        getStructure(),
        currentWavelength(),
        Number($("distance").value),
        model?.requested?.hkl,
        0,
        nextMount,
        nextAxis,
        geometry(),
        currentProbe(),
        currentExcitationTol(),
        { dynamical: edDynamical, thicknessNm: currentThicknessNm() },
      );
      mounting = nextMount;
      spindle = nextAxis;
      customMount = true;
      rock = angle >= -180 && angle <= 180 ? angle : wrappedAngle(angle);
      azimuth = 0;
      edBeta = 0;
      adoptModel(prepared);
      tracked = null;
      message = "";
      render();
      $("mount-status").textContent = "Orientation applied. The scan starts from this matrix at ω = 0°.";
    } catch (error) {
      $("mount-status").textContent = error.message;
    }
  };
  $("clear-mount").onclick = () =>
    safely(() => {
      resetMountForm();
      rock = azimuth = 0;
      edBeta = 0;
      configure(null);
      message = "";
      render();
    });
  function applyCalibration(hkl = model?.requested?.hkl ?? chosen?.point.hkl ?? null, tilt = 0) {
    const { data, name } = pendingCalibration;
    const shape = [$("rows"), $("cols")].map((el) => Number(el.value));
    const detector = calibratedDetector(data, shape);
    const wavelength = data.wavelength ?? currentWavelength();
    const priorProbe = currentProbe();
    const poniProbe = priorProbe === "electron" && wavelength > 0.1 ? "xray" : priorProbe;
    const prepared = detectorModel(
      getStructure(),
      wavelength,
      data.distance,
      hkl,
      tilt,
      mounting,
      spindle,
      detector,
      poniProbe,
      poniProbe === "electron" ? currentExcitationTol() : 0,
      { dynamical: edDynamical, thicknessNm: currentThicknessNm() },
    );
    if (!panel)
      previousGeometry = {
        outline: $("outline").value,
        distance: $("distance").value,
        wavelength: String(currentWavelength()),
        probe: priorProbe,
      };
    panel = detector;
    activeCalibration = {text: pendingCalibration.text, name, shape};
    $("outline").value = "calibrated";
    $("outline").disabled = true;
    $("distance").value = data.distance;
    if ($("wavelength")) $("wavelength").value = wavelength;
    if (radiation) {
      lockingPoni = true;
      try {
        if (poniProbe !== priorProbe) radiation.set({ probe: poniProbe });
        radiation.lock({ kind: "poni", name }, data.wavelength ?? undefined);
      } finally {
        lockingPoni = false;
      }
      syncRadiationNote();
      syncEdControls();
    }
    $("distance").disabled = $("diameter").disabled = true;
    $("clear-poni").hidden = false;
    adoptModel(prepared);
    message = "";
    render();
    $("poni-status").textContent =
      name +
      " · " +
      detector.caption +
      ". Set the crystal mounting and scan axis under Orientation. Coordinates refer to the calibrated image. Custom pixel masks are omitted.";
  }
  async function loadPoniFile(file) {
    const version = ++calibrationVersion;
    pendingCalibration = null;
    $("shape").hidden = true;
    if (!file) return;
    try {
      const text = await file.text();
      const data = readPoni(text);
      if (version !== calibrationVersion) return;
      pendingCalibration = { data, text, name: file.name };
      $("rows").value = data.shape?.[0] ?? "";
      $("cols").value = data.shape?.[1] ?? "";
      $("shape").hidden = false;
      if (data.shape) applyCalibration();
      else $("poni-status").textContent = "Enter the calibrated image shape for " + file.name + ".";
    } catch (error) {
      if (version === calibrationVersion) $("poni-status").textContent = error.message;
    }
  }
  $("poni").onchange = (e) => loadPoniFile(e.target.files[0]);
  $("shape").onsubmit = (e) => {
    e.preventDefault();
    try {
      applyCalibration();
    } catch (error) {
      $("poni-status").textContent = error.message;
    }
  };
  $("clear-poni").onclick = () =>
    safely(() => {
      activeCalibration = panel = pendingCalibration = null;
      calibrationVersion++;
      $("poni").value = "";
      $("poni-status").textContent = "";
      $("shape").hidden = $("clear-poni").hidden = true;
      $("distance").disabled = $("diameter").disabled = false;
      $("outline").disabled = false;
      $("outline").value = previousGeometry.outline;
      showDimensions();
      $("distance").value = previousGeometry.distance;
      if ($("wavelength")) $("wavelength").value = previousGeometry.wavelength;
      if (radiation) {
        lockingPoni = true;
        try {
          radiation.unlock();
          if (previousGeometry.probe && previousGeometry.probe !== currentProbe()) {
            radiation.set({ probe: previousGeometry.probe });
          }
          if (Number.isFinite(Number(previousGeometry.wavelength)) && Number(previousGeometry.wavelength) > 0) {
            radiation.set({ wavelength: Number(previousGeometry.wavelength) });
          }
        } finally {
          lockingPoni = false;
        }
        syncRadiationNote();
        syncEdControls();
      }
      edBeta = 0;
      configure(model?.requested?.hkl ?? null);
      message = "";
      render();
    });
  if ($("link")) $("link").onchange = syncMain;
  document.getElementById("ewald-beam").onclick = sphereCamera.alongBeam;
  document.getElementById("ewald-in").onclick = () => sphereCamera.zoom(1.25);
  document.getElementById("ewald-out").onclick = () => sphereCamera.zoom(0.8);
  document.getElementById("ewald-reset").onclick = sphereCamera.reset;
  $("point-size").oninput = () => {
    $("point-scale").value = $("point-size").value + "%";
    redrawSphere();
  };
  function alignZoneAxis(text) {
    safely(() => {
      const struct = getStructure();
      if (!struct) return;
      const uvw = parseMillerIndices(text);
      if ($("zone")) $("zone").value = uvw.join(" ");
      mounting = zoneAxisMounting(analysisCell(struct).basis, uvw);
      customMount = true;
      rock = 0;
      azimuth = 0;
      edBeta = 0;
      configure(null, 0);
      tracked = null;
      message = `Beam aligned along zone axis [${uvw.join(" ")}]`;
      render();
    });
  }
  $("ed-mode-pad")?.addEventListener("click", () => {
    stopEdTiltLoop();
    edTiltMode = "pad";
    syncEdControls();
  });
  $("ed-mode-sliders")?.addEventListener("click", () => {
    stopEdTiltLoop();
    edTiltMode = "sliders";
    syncEdControls();
  });
  $("ed-zero")?.addEventListener("click", () => {
    stopEdTiltLoop();
    if (!model) return;
    safely(() => {
      rock = 0;
      edBeta = 0;
      azimuth = 0;
      model.setTilt(0);
      if (model.detector.project) updateCrossings();
      message = "";
      render(chosen?.point);
    });
  });
  const commitEdNumeric = () => {
    if (!model || currentProbe() !== "electron") return;
    safely(() => {
      const a = Number($("ed-alpha")?.value);
      const b = Number($("ed-beta")?.value);
      const p = Number($("ed-phi")?.value);
      if (Number.isFinite(a)) rock = Math.max(-180, Math.min(180, a));
      if (Number.isFinite(b)) {
        edBeta = Math.max(-180, Math.min(180, b));
        model.setTilt(edBeta);
      }
      if (Number.isFinite(p)) {
        azimuth = Math.max(-180, Math.min(180, p));
        if (model.detector.project) updateCrossings();
      }
      message = "";
      render(chosen?.point);
    });
  };
  $("ed-alpha")?.addEventListener("change", commitEdNumeric);
  $("ed-beta")?.addEventListener("change", commitEdNumeric);
  $("ed-phi")?.addEventListener("change", commitEdNumeric);
  const edPhiSlider = $("ed-phi-slider");
  if (edPhiSlider) {
    edPhiSlider.addEventListener("input", () => {
      if (!model || currentProbe() !== "electron") return;
      safely(() => {
        azimuth = Math.max(-180, Math.min(180, Number(edPhiSlider.value)));
        if (model.detector.project) updateCrossings();
        message = "";
        render(chosen?.point);
      });
    });
    edPhiSlider.addEventListener("dblclick", () => {
      if (!model || currentProbe() !== "electron") return;
      safely(() => {
        azimuth = 0;
        if (model.detector.project) updateCrossings();
        message = "";
        render(chosen?.point);
      });
    });
  }

  // 2D spring-return TEM joystick pad
  const edPad = $("ed-pad");
  const edPuck = $("ed-puck");
  if (edPad && edPuck) {
    const maxR = 42;
    const setPuck = (dx, dy) => {
      edPuck.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    };
    const updatePad = (e) => {
      const rect = edPad.getBoundingClientRect();
      let dx = e.clientX - (rect.left + rect.width / 2);
      let dy = e.clientY - (rect.top + rect.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      setPuck(dx, dy);
      edVelAlpha = edRateFromDeflection(dx / maxR);
      edVelBeta = edRateFromDeflection(-dy / maxR);
      if (edVelAlpha || edVelBeta) startEdTiltLoop();
      else stopEdTiltLoop();
    };
    const releasePad = () => {
      edPad.classList.remove("dragging");
      setPuck(0, 0);
      stopEdTiltLoop();
    };
    edPad.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      edPad.focus({ preventScroll: true });
      edPad.setPointerCapture(e.pointerId);
      edPad.classList.add("dragging");
      updatePad(e);
    });
    edPad.addEventListener("pointermove", (e) => {
      if (edPad.hasPointerCapture(e.pointerId)) updatePad(e);
    });
    edPad.addEventListener("pointerup", releasePad);
    edPad.addEventListener("pointercancel", releasePad);
    edPad.addEventListener("lostpointercapture", releasePad);
    edPad.addEventListener("keydown", (e) => {
      if (!model || currentProbe() !== "electron") return;
      const step = e.shiftKey ? 1 : 0.1;
      const wrapSigned = (deg) => {
        const w = ((deg + 180) % 360 + 360) % 360 - 180;
        return Number(w.toFixed(3));
      };
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        safely(() => {
          rock = wrapSigned(signedAngle(rock) + (e.key === "ArrowRight" ? step : -step));
          message = "";
          render();
        });
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        safely(() => {
          edBeta = wrapSigned(edBeta + (e.key === "ArrowUp" ? step : -step));
          model.setTilt(edBeta);
          message = "";
          render();
        });
      }
    });
  }

  // Two 1D spring-return sliders
  const wireSpringSlider = (sliderId, outId, axisKey) => {
    const el = $(sliderId);
    const out = $(outId);
    if (!el) return;
    const release = () => {
      el.value = "0";
      if (axisKey === "alpha") edVelAlpha = 0;
      else edVelBeta = 0;
      if (out) out.textContent = "0°/s";
      if (edVelAlpha === 0 && edVelBeta === 0) stopEdTiltLoop();
    };
    el.addEventListener("input", () => {
      const rate = edRateFromDeflection(Number(el.value));
      if (axisKey === "alpha") edVelAlpha = rate;
      else edVelBeta = rate;
      if (out) out.textContent = `${rate >= 0 && rate > 0.05 ? "+" : ""}${rate.toFixed(1)}°/s`;
      if (edVelAlpha || edVelBeta) startEdTiltLoop();
      else stopEdTiltLoop();
    });
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("keyup", release);
    el.addEventListener("change", release);
    el.addEventListener("blur", release);
  };
  wireSpringSlider("ed-spring-alpha", "ed-rate-alpha", "alpha");
  wireSpringSlider("ed-spring-beta", "ed-rate-beta", "beta");

  // Direct drag-to-tilt on the 2D Detector canvas in Electron mode
  const detectorSvg = $("image");
  if (detectorSvg) {
    let imgDrag = null;
    let suppressImgClick = false;
    const wrapSigned = (deg) => {
      const w = ((deg + 180) % 360 + 360) % 360 - 180;
      return Number(w.toFixed(3));
    };
    detectorSvg.addEventListener("pointerdown", (e) => {
      if (panel || currentProbe() !== "electron" || !model || e.button !== 0 || !e.isPrimary) return;
      imgDrag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        rock: signedAngle(rock),
        beta: edBeta,
        phi: azimuth,
        moved: false,
      };
    });
    detectorSvg.addEventListener("pointermove", (e) => {
      if (!imgDrag || e.pointerId !== imgDrag.id) return;
      const dx = e.clientX - imgDrag.x;
      const dy = e.clientY - imgDrag.y;
      if (!imgDrag.moved && Math.hypot(dx, dy) < 4) return;
      if (!imgDrag.moved) {
        imgDrag.moved = true;
        detectorSvg.setPointerCapture?.(e.pointerId);
        detectorSvg.style.cursor = "grabbing";
      }
      const degPerPx = 0.04;
      const phiRad = (imgDrag.phi * Math.PI) / 180;
      const c = Math.cos(phiRad),
        s = Math.sin(phiRad);
      rock = wrapSigned(imgDrag.rock + (-c * dx - s * dy) * degPerPx);
      edBeta = wrapSigned(imgDrag.beta + (-s * dx + c * dy) * degPerPx);
      model.setTilt(edBeta);
      message = "";
      render(chosen?.point);
    });
    const endImgDrag = (e) => {
      if (!imgDrag || e.pointerId !== imgDrag.id) return;
      if (imgDrag.moved) {
        suppressImgClick = true;
        setTimeout(() => { suppressImgClick = false; }, 0);
        if (detectorSvg.hasPointerCapture?.(e.pointerId)) detectorSvg.releasePointerCapture(e.pointerId);
      }
      detectorSvg.style.cursor = "";
      imgDrag = null;
    };
    detectorSvg.addEventListener("pointerup", endImgDrag);
    detectorSvg.addEventListener("pointercancel", endImgDrag);
    detectorSvg.addEventListener(
      "click",
      (e) => {
        if (suppressImgClick) {
          e.stopPropagation();
          e.preventDefault();
        }
      },
      true,
    );
  }
  $("zone-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    alignZoneAxis($("zone")?.value || "1 0 0");
  });
  document.querySelectorAll("#detector-ed-bar [data-zone]").forEach((btn) => {
    btn.addEventListener("click", () => alignZoneAxis(btn.dataset.zone));
  });
  $("relrod")?.addEventListener("input", () => {
    syncEdControls();
    if (!model || !isActive()) return;
    safely(() => {
      model.setExcitationTol(currentExcitationTol());
      message = "";
      render(chosen?.point);
    });
  });
  $("thickness")?.addEventListener("input", () => {
    syncEdControls();
    if (!model || !isActive()) return;
    safely(() => {
      model.setEdOptions({ thicknessNm: currentThicknessNm() });
      message = "";
      render(chosen?.point);
    });
  });
  const setSaedMode = (nextDynamical) => {
    edDynamical = nextDynamical;
    syncEdControls();
    syncViewCaption();
    if (!model || !isActive()) return;
    safely(() => {
      model.setEdOptions({ dynamical: edDynamical });
      updateCrossings();
      message = "";
      render(chosen?.point);
    });
  };
  $("ed-dynamical")?.addEventListener("click", () => setSaedMode(true));
  $("ed-kinematical")?.addEventListener("click", () => setSaedMode(false));
  syncEdControls();
  $("ring").onchange = redrawDetector;
  function exportSettingsCaption() {
    if (currentProbe() === "electron") {
      const zone = currentZoneAxisText();
      const hasDbl = spots.some((s) => s.doubleDiffraction);
      const signedPhi = azimuth >= -180 && azimuth <= 180 ? azimuth : signedAngle(wrappedAngle(azimuth));
      return (
        `Electron · ${formatRadiationEnergy("electron", model.wavelength)} (λ = ${model.wavelength} Å) · Camera length ${model.distance} mm` +
        (zone ? ` · Zone ${zone}` : "") +
        ` · ${edDynamical ? "Dynamical" : "Kinematical"} (t = ${Math.round(model.thicknessNm)} nm, s_max = ${model.excitationTol.toFixed(3)} Å⁻¹)` +
        ` · Tilt α = ${signedAngle(rock).toFixed(2)}°, β = ${edBeta.toFixed(2)}°, φ = ${signedPhi.toFixed(2)}°` +
        (hasDbl ? " · Dashed ring = double diffraction" : "")
      );
    }
    const prefix = currentProbe() === "neutron" ? "Neutron · " : "";
    return `${prefix}λ = ${model.wavelength} Å · Distance ${model.distance} mm · ω = ${$("omega-value").textContent} · Beam rotation ${$("azimuth-value").textContent}`;
  }
  $("save").onclick = async () => {
    $("save-error").textContent = "";
    try {
      await saveDetectorPNG({
        sphere: $("ewald"),
        detector: $("image"),
        detectorSize: model.detector.caption,
        sample: document.getElementById("name").textContent,
        settings: exportSettingsCaption(),
      });
    } catch {
      $("save-error").textContent = "Could not save the diffraction image. Please try again.";
    }
  };
  $("save-svg").onclick = async () => {
    if (!model) return;
    $("save-error").textContent = "";
    try {
      await saveDetectorSVG({
        sphere: $("ewald"),
        detector: $("image"),
        detectorSize: model.detector.caption,
        sample: document.getElementById("name").textContent,
        settings: exportSettingsCaption(),
      });
    } catch {
      $("save-error").textContent = "Could not save the diffraction SVG. Please try again.";
    }
  };
  $("spots").onchange = () => select(spots[$("spots").selectedIndex]);
  $("explain").onclick = () => {
    if (chosen) onExplain(chosen.point.hkl, model.wavelength);
  };
  const api = {
    activate,
    deactivate,
    open,
    loadPoniFile,
    exportState() {
      if (!model) return null;
      return {open:isActive(), mounting, spindle, customMount, tilt:model.tilt, rock, azimuth,
        hkl:model.requested?.hkl, selected:chosen?.point.hkl, tracked:tracked?.hkl, query:$("hkl").value,
        calibration:activeCalibration, manual: panel ? previousGeometry : null,
        outline:$("outline").value, wavelength:model.wavelength, distance:model.distance,
        diameter:$("diameter").value, width:$("width").value, height:$("height").value,
        camera:{...sphereCamera.view}, ring:$("ring").checked, link:Boolean($("link")?.checked),
        pointSize:$("point-size").value, animate:$("animate").checked,
        wedge:$("wedge").open, from:$("from").value, to:$("to").value, cone:$("cone").value,
        edBeta, edTiltMode, edDynamical, thickness:$("thickness")?.value ?? "30",
        zone:$("zone")?.value ?? "1 0 0", relrod:$("relrod")?.value ?? "0.02",
        savedElectronDistance, savedNonElectronDistance, savedNonElectronMount};
    },
    restoreState(state) {
      restoringState = true;
      try {
      if (isActive()) close();
      stopStep();
      stopEdTiltLoop();
      resetMountForm();
      restoredCamera = false;
      savedNonElectronMount = state?.savedNonElectronMount && Array.isArray(state.savedNonElectronMount.mounting)
        ? state.savedNonElectronMount
        : null;
      pendingProbeTransition = null;
      lastDetectorProbe = currentProbe();
      edBeta = Number.isFinite(state?.edBeta) ? state.edBeta : 0;
      edTiltMode = state?.edTiltMode === "sliders" ? "sliders" : "pad";
      edDynamical = state?.edDynamical !== false;
      const validPositiveStr = (v, fb) =>
        typeof v === "string" && Number.isFinite(Number(v)) && Number(v) > 0 ? v : fb;
      savedElectronDistance = validPositiveStr(state?.savedElectronDistance, "2500");
      savedNonElectronDistance = validPositiveStr(state?.savedNonElectronDistance, "100");
      if ($("zone")) $("zone").value = typeof state?.zone === "string" ? state.zone : "1 0 0";
      if ($("relrod")) {
        const rr = Number(state?.relrod);
        $("relrod").value = Number.isFinite(rr) ? String(Math.max(0.002, rr)) : "0.02";
      }
      if ($("thickness")) $("thickness").value = state?.thickness != null ? String(state.thickness) : "30";
      syncEdControls();
      closedRotation = null;
      model = activeCalibration = pendingCalibration = panel = null;
      calibrationVersion++;
      if (radiation) {
        lockingPoni = true;
        try { radiation.unlock(); } finally { lockingPoni = false; }
      }
      $("shape").hidden = $("clear-poni").hidden = true;
      $("poni").value = $("poni-status").textContent = "";
      $("outline").disabled = $("distance").disabled = $("diameter").disabled = false;
      $("outline").value = "circle";
      if ($("link")) $("link").checked = false;
      for (const id of ["wavelength", "distance", "width", "height", "diameter", "from", "to", "cone"])
        if ($(id)) $(id).value = state?.[id] ?? $(id).defaultValue;
      $("wedge").open = state?.wedge === true;
      if (!state) {
        $("point-size").value = $("point-size").defaultValue;
        $("point-scale").value = $("point-size").value + "%";
        $("ring").checked = $("ring").defaultChecked;
        $("animate").checked = $("animate").defaultChecked;
        showDimensions();
        syncRadiationNote();
        return;
      }
      if (!embedded && state.open) show();
      safely(() => {
        // Saved mounting is already in the internal Cartesian frame.
        mountingMatrix(state.mounting, "U", identity, identity);
        mounting = state.mounting;
        spindle = unitAxis(state.spindle);
        customMount = Boolean(state.customMount);
        $("matrix").value = mounting.map(row => row.join(" ")).join("\n");
        $("axis").value = spindle.join(" ");
        $("outline").value = state.outline === "rectangle" ? "rectangle" : "circle";
        rock = Number.isFinite(state.rock) ? state.rock : 0;
        azimuth = Number.isFinite(state.azimuth) ? state.azimuth : 0;
        const hkl = state.hkl == null ? null : parseMillerIndices(state.hkl.join(" "));
        const tilt = Number.isFinite(state.tilt) ? state.tilt : 0;
        if (state.calibration) {
          const {text,name,shape} = state.calibration;
          pendingCalibration = {text,name,data:readPoni(text)};
          $("rows").value = shape[0]; $("cols").value = shape[1];
          $("shape").hidden = false;
          applyCalibration(hkl, tilt);
          previousGeometry = state.manual ?? previousGeometry;
        } else configure(hkl, tilt);
        $("hkl").value = state.query ?? "2 0 0";
        $("point-size").value = state.pointSize ?? 100;
        $("point-scale").value = $("point-size").value + "%";
        $("ring").checked = state.ring !== false;
        $("animate").checked = state.animate === true;
        if ($("link")) $("link").checked = state.link === true;
        sphereCamera.restore(state.camera);
        restoredCamera = Boolean(state.camera);
        message = "";
        updateCrossings();
        const activeSpots = model.spots(rock,azimuth);
        const selectedSpot = activeSpots.find(s => s.point.hkl.join() === state.selected?.join());
        tracked = activeSpots.find(s => s.point.hkl.join() === state.tracked?.join())?.point ?? model.requested;
        render(selectedSpot?.point);
      });
      } finally {
        restoringState = false;
      }
    },
    beginSpecimenDrag() {
      snapRemainder = null;
    },
    rotateSpecimen(cameraFromCrystal, degreesPerPixel) {
      if (!model || !isActive() || !$("link")?.checked) return;
      stopStep();
      const { right, up, eye } = cameraAxes(sphereCamera.view);
      let end = matMul(transpose([right, up, eye]), cameraFromCrystal);
      const start = model.orientation(rock, azimuth);
      // Each sample starts from the current trackball orientation. Restore
      // just the motion held back at the preceding reflection.
      if (degreesPerPixel && snapRemainder) end = matMul(end, snapRemainder);
      const crossing = degreesPerPixel
        ? model.crossedDuringTurn(start, end, dragSnapPixels * degreesPerPixel, chosen?.point)
        : null;
      snapRemainder = crossing?.remainder ?? null;
      ({ rock, azimuth } = model.followTurn(start, crossing?.orientation ?? end, rock, azimuth));
      if (currentProbe() === "electron") edBeta = model.tilt;
      if (mounting !== model.mounting) {
        mounting = model.mounting;
        customMount = true;
        $("convention").value = "U";
        $("frame").value = "viewer";
        $("axis").value = model.axis.map((v) => Number(v.toPrecision(12))).join(" ");
        $("matrix").value = mounting
          .map((row) => row.map((v) => Number(v.toPrecision(12))).join(" "))
          .join("\n");
        $("mount-status").textContent = "Mounting set by rotating the linked main crystal.";
      }
      updateCrossings();
      tracked = null;
      message = "";
      render(crossing?.point ?? chosen?.point, Boolean(crossing));
    },
    setStructure() {
      stopStep();
      stopEdTiltLoop();
      if (closedRotation && $("link")) $("link").checked = false;
      closedRotation = null;
      restoredCamera = false;
      model = null;
      dirty = false;
      resetMountForm();
      rock = azimuth = edBeta = 0;
      $("hkl").value = "2 0 0";
      if (isActive()) activate();
    },
  };
  return api;
}
