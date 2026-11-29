# Changelog

## Unreleased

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
