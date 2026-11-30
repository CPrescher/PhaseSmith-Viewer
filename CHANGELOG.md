# Changelog

## [v1.5.0](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.5.0) · 2026-11-30

### Added

- **Physically accurate Electron Diffraction (PhaseSmith engine)**:
  - Replaced approximate Waasmaier–Kirfel Mott–Bethe finite differences with native **Lobato–Van Dyck (2014)** relativistic Dirac–Fock neutral-atom elastic electron scattering factors ($Z = 1\dots 103$, `H`..`Lr`), relativistic Lorentz $\gamma = 1 + eU/(m_e c^2)$ scaling, and unrestricted high-angle $s > 6\text{ Å}^{-1}$ evaluation.
  - **Many-beam Bloch-wave dynamical SAED in Detector**: added **Dynamical** (Hermitian Bloch-wave) vs. **Kinematical** ($\operatorname{sinc}^2(\pi t s_g)$) toggle and physical **Thickness $t$** (`2–200 nm`) slider in Electron mode, capturing dynamical double diffraction (e.g. `Si (002)` on `[110]`, highlighted with a dashed halo and dedicated Detector footer legend), Gjønnes–Moodie dynamical extinctions (e.g. `Si (020)` on `[001]`), pendellösung oscillations, and two-beam extinction distance $\xi_g$ readouts.
  - **Blackman two-beam powder electron correction**: added optional crystallite **Thickness** (`nm`) in **Powder settings** when Electron is selected.

### Fixed

- **Reflection Explorer probe units and model notes**: atom/group scattering detail lines and model descriptions in **Reflection** now display probe-appropriate units (`e`, `fm`, `Å`) and scattering models instead of hardcoded X-ray text.
- **SAED Ewald selection & `Zone [uvw]` field**: selected SAED spots (including kinematically forbidden double-diffraction spots) now highlight on the Ewald sphere, SAED basis labels avoid colliding with `+y` / `+z` axis markers, and `Zone [uvw]` is right-aligned with full-triplet click/double-click selection and touch keypad support.

## [v1.4.0](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.4.0) · 2026-11-29

### Added

- **Neutron & Electron diffraction probes**: choose **X-ray**, **Neutron**, or **Electron** in the **Diffraction** radiation bar with probe-specific presets (`Cu / Mo / Ag`, `Thermal / Reactor / Cold`, `80 / 100 / 200 / 300 kV`) and live `keV` / `meV` / `kV` readouts. Neutron mode uses bound coherent scattering lengths $b_c$ (distinguishing `H` and `D` / `H-2`) and constant-wavelength Lorentz factors; Electron mode uses neutral-atom Mott–Bethe form factors and relativistic wavelengths.
- **TEM / SAED Electron Diffraction in Detector**: switching Detector to **Electron** enters a thin-foil SAED workspace with per-probe camera length memory (`2500 mm` default), **Zone `[uvw]`** alignment presets and live overbar zone badge, adjustable relrod excitation-error tolerance $s_{\max}$, direct drag-to-tilt on the detector canvas, and spring-return **Pad** (2D joystick) / **Sliders** double-tilt `α` & `β` controls.
- **TCH pseudo-Voigt powder profiles**: choose between constant-FWHM **Gaussian** (down to `0.0005°` for sharp ED peaks) and area-conserving **Thompson–Cox–Hastings (TCH) pseudo-Voigt** (`U, V, W, X, Y`) in **Powder settings**.
- **Powder vertical auto-scaling on zoom & pan**: zooming or right-drag panning horizontally in the Powder plot automatically rescales the vertical axis (`Linear`, `√I`, `Log(I)`) and peak-label threshold to the visible peaks.
- **Context-aware Diffraction help (`?`)**: opens the exact documentation section for the active tab and probe.
- **Contextual Overlays visibility toggle**: appears in the lower-left bar whenever at least one plane or direction exists.

### Changed

- **Streamlined Structure pane**: removed redundant site-coordination and polyhedra tables (CN and volumes remain in **Bonds & polyhedra** and **Info**), enlarged the wide sites table, enforced a `360 px` desktop dock width, made site rows click-to-select only, and formatted oxidation states as superscripts (`Al³⁺`, `O²⁻`) in the sites table.

### Fixed

- **Constant-$d$ probe switching in Powder**: switching between X-ray, Neutron, and Electron in `2θ` mode converts `2θ min` / `2θ max` via Bragg's law to preserve the same $d$-spacing range (preventing reflection-limit overflows on large cells such as Albite) and updates default FWHM across `2θ`, `Q`, and `d` modes.
- **Non-standard CIF symmetry preservation**: editing sites in structures with explicit non-standard CIF symmetry operations (e.g. Albite `C -1`, `Pbnm`) preserves all explicit symops and full unit-cell multiplicity until a new space group is explicitly chosen in **Cell & Sym**.

## [v1.3.0](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.3.0) · 2026-11-29

### Added

- **Unified Structure pane & live Structure Editor**: merged **Sites** and **Edit** into a single **Structure** tool (`Sites`, `Cell & Sym`, and `CIF` tabs) plus a **New** structure button in the header. Edit unit-cell parameters with automatic crystal-system locking across all 230 space groups (with overbar notation), add/duplicate/remove asymmetric sites, pick elements and chemically valid oxidation states from an interactive Periodic Table, adjust isotropic ($B_{\text{iso}}$ / $U_{\text{iso}}$) or anisotropic ($B_{ij}$ / $U_{ij}$) thermal parameters, nudge coordinates with a hold-and-drag rubberband velocity tuner, and edit or export raw CIF — all integrated with main Undo/Redo.
- **Detector `Inspect in 3D`**: pins the active `(hkl)` plane family into **Planes** and aligns the main 3D crystal to the Bragg orientation while keeping the XRD workspace open for free 3D orbiting.
- **Powder X-axis range conversion**: switching X axis between `2θ (°)`, `Q (Å⁻¹)`, and `d (Å)` converts the active min/max range fields and units automatically.

### Changed

- **Unified `.ps-well` input controls**: standardized parameter inputs across Structure, Bonds & Polyhedra, Planes, Directions, Powder, Reflection, Detector, Distances, and Export, with structured 2-row card headers and a cleaner 1 px active highlight on the tool rail.
- **Zero-flicker live recalculation**: Interatomic Distances and Powder XRD preserve plots, tables, and filters during live structure edits, paced by an adaptive round-trip rate limiter.
- **Sharper 3D lines**: improved unit-cell and polyhedron edge widths, resolution initialization, and depth-write behavior for cleaner rendering alongside transparent polyhedra.
- Removed the redundant **Save exercise** and **Link main view** controls in favor of **⋯ → Save project** and **Inspect in 3D**.

## [v1.2.0](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.2.0) · 2026-11-28

- Solid Matte Precision Studio visual refresh with combined floating **XRD** workspace (**Powder**, **Reflection**, and **Detector** tabs with shared radiation bar and active `(hkl)` chip).
- Open `?example=halite-222` to explore a halite unit cell with five parallel (222) planes already visible.

## [v1.0.2](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.0.2) · 2026-11-22

- In the two-column diffraction detector, the Ewald sphere and detector spots share a drawing row that scales with the panel width.
- Touch numeric keypads use a three-column digit grid with a one-cell Backspace and a three-row Enter key. The keypad follows its field when a panel moves and stays open during repeated Backspace taps.

## [v1.0.1](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.0.1) · 2026-11-22

### Changed

- Distance dashes, angle legs, and angle arcs are now 2.5 pixels wide on screen and keep that width as you zoom.
- A dashed gold ring highlights each selected atom in both themes.

### Fixed

- Aragonite now shows the triangular O–O–O face around carbon when C–O coordination is enabled, even though the carbon atom sits slightly outside the oxygen plane.
- On iPad and other touch devices, the **Overlays** and **Analysis** menus fit their contents, and opening the structure library leaves the keyboard closed until you tap the search field.
- Touch editors keep the active field visible above the on-screen keyboard. Plane (hkl) and direction [uvw] keypads have a wide Space key beside the first row of digits. The direction keypad shows one decimal separator for the browser locale. Typed and pasted directions accept either decimal commas or points. Devices without a floating keypad use the native text keyboard for these fields.
- On high-density touchscreens, the crystal view uses a lower resolution during rotation, panning, and pinching. Full detail returns when motion settles.
- The Reflection Explorer stops requesting frames when idle. During wave animation, only the curves and their markers move.

## [v1.0.0](https://github.com/CPrescher/PhaseSmith-Viewer/releases/tag/v1.0.0)

- Open a CIF or choose a structure from the built-in library. Measure atomic distances and angles, inspect coordination polyhedra, and display lattice planes, directions, and symmetry elements.
- Explore pair-distance distributions, simulate powder diffraction, and inspect single-crystal reflections on the Ewald sphere and detector.
- Save a scene as a portable `.psv` project, export an image or rotation movie, and use the viewer and guide offline with the macOS or Windows app.
- After a pan, rotating the crystal keeps its center at the chosen screen position.
- Switching settings panels keeps the Detector and other analysis windows open. The Detector uses the sample name from the viewer header for exports and omits the duplicate label in the panel.
