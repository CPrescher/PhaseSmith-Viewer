# Pair distances and diffraction

Choose **Distances** or **Diffraction** in the analysis group of the right-hand rail (on a phone, open **Tools**). **Diffraction** opens the shared diffraction workspace with **Powder**, **Reflection**, and **Detector** tabs. **Reflection** explains one indexed reflection; **Detector** predicts where reflections land. The main crystal remains stationary when opening any of these tools. Drag a window’s title to move it; close it with its active launcher, **×**, or **Escape**.

Both calculations use the **full symmetry-expanded unit cell**. The displayed extent, hidden spheres, boundary copies, and asymmetric-unit view do not change their results. Plot preferences are saved in the browser session and in `.psv` projects.

## Pair distances

Choose **Distances** from the tools, set the lower and upper distance limits, and optionally select an element pair. On compact screens, expand **Plot settings · range and appearance** to edit the limits. The defaults are **0–6 Å**, all atom pairs, and a grouping tolerance of **0.001 Å**.

Each line represents a distance group. Its position is the mean distance, and its height counts **unordered geometric pairs per unit cell**. Periodic neighbors are included automatically, including pairs across cell faces and nonzero translations of a site onto itself.

<ViewerFigure name="pair-distances" alt="Pair-distance plot for rock salt with separate colors for Na–Cl, Na–Na and Cl–Cl contributions." />

### Read the counts

A simple cubic cell containing one atom has six nearest neighbors around each atom but only **three unordered nearest-neighbor pairs per cell**: each shared pair is counted once. A peak height is therefore not generally a coordination number.

Nearly equal distances are grouped only when their full spread fits inside the tolerance. Increasing the tolerance combines close distances; it does not move atoms. Pair types have consistent colors across the plot, legend, and table. Overlapping types contribute colored segments to the same line.

Pair labels usually put the common anion on the right, such as Si–O or Na–Cl. This is a naming convention, not an assigned oxidation state.

### Inspect and export

Select a line or table row for its distance and counts. **Show all** expands the table, and **Save CSV** exports all values, including rows not currently displayed.

::: warning Geometric distribution, not an experimental PDF
Zero-occupancy sites are omitted. Partially occupied sites count as whole geometric sites; disorder correlations are not modeled. The plot is neither scattering weighted nor normalized as an experimental pair distribution function.
:::

The maximum distance is **30 Å**. A large structure or range can exceed the work limit sooner. Reduce the upper limit or choose one element pair when the calculation reports that the request is too large.

## Powder diffraction (X-ray)

Choose **Powder** from the tools, then set:

| Setting | Default | Meaning |
| --- | --- | --- |
| Wavelength | 1.5406 Å | Incident X-ray wavelength |
| From / To 2θ | 5–90° | Scattering-angle range |
| Peak FWHM | 0.15° 2θ | Gaussian width for the illustrated profile |

Use **FWHM = 0** for sticks. A nonzero width must be at least **0.0005°** and at most **2°**. Wavelengths can range from **0.005 to 10 Å**, and 2θ limits from **0.01 to 170°**, subject to the form-factor range below. Drag across the plot to zoom horizontally (the vertical axis automatically rescales to the peaks in view, including when panning left or right with right-drag). Switching between **X-ray**, **Neutron**, and **Electron** in **2θ** mode automatically converts `2θ min` / `2θ max` at constant *d*-spacing so the same reflections remain in range.

<ViewerFigure name="powder" alt="Calculated rock-salt powder pattern with wavelength, angular range, and peak-width controls." />

### What is calculated?

The viewer calculates reciprocal-lattice positions and occupancy-weighted structure factors using PhaseSmith’s neutral-atom Waasmaier–Kirfel X-ray form factors. Reflections with the same spacing are summed, including multiplicity and Friedel mates. A conventional unpolarized powder Lorentz–polarization correction is applied.

The table and CSV give **integrated line intensities**, scaled so the strongest line is 100. The Gaussian display is separately scaled so its highest profile value is 100. Consequently, profile heights and table intensities are not interchangeable when peaks overlap.

The table shows a representative Miller index for each line. The CSV retains the enumerated indices with opposite-sign Friedel mates implied. Select a line or row to see its d spacing, 2θ, relative intensity, and multiplicity. Switching **X axis** between **2θ (°)**, **Q (Å⁻¹)**, and **d (Å)** converts the active min/max range fields automatically. While editing a structure in the **Structure** pane, both Powder XRD and Interatomic Distances update live without flicker.

### Compare a measured trace

Under **Measured powder trace**, open an XY, DAT, XYE, TXT, or CSV file with 2θ in degrees in the first column and intensity in the second. Separate columns with whitespace or commas. The viewer draws the measured trace in orange and scales its visible range independently. Select a position on the plot to read the nearest measured sample in its original units and the angular difference from the nearest calculated line.

Select a calculated line, choose a **Reflection family**, and select **Explain this peak** to open the phase sum at the same wavelength. A line can contain distinct families with coincident spacings, such as cubic (511) and (333).

### Peak profile models (Gaussian & TCH pseudo-Voigt)

Under **Powder settings**, choose **Profile**:
- **Gaussian (default):** Single constant **FWHM** across 2θ (enter `0` for sticks; nonzero values from `0.0005°` to `2°`).
- **TCH pV:** Thompson–Cox–Hastings pseudo-Voigt profile with angle-dependent Gaussian Caglioti parameters **U, V, W** (deg²) and Lorentzian strain/size parameters **X, Y** (deg), conserving integrated line intensity across 2θ.

### Neutron diffraction

Select **Neutron** in the Diffraction radiation bar to switch from X-ray form factors to PhaseSmith’s constant bound coherent neutron scattering lengths *b*<sub>c</sub> (in `fm`), including distinct values for hydrogen (`H`, −3.74 fm) and deuterium (`D` / `H-2`, +6.67 fm), with constant-wavelength neutron Lorentz corrections and live energy readout in `meV`. Reflection Explorer displays structure-factor amplitudes in `fm` and `|F|²` in `fm²`.

### Electron diffraction (SAED)

Select **Electron** in the Diffraction radiation bar to use PhaseSmith’s neutral-atom **Lobato–Van Dyck (2014)** elastic electron scattering factors (in `Å`, scaled by the relativistic Lorentz factor *γ* = 1 + *eU* / *m*<sub>e</sub>*c*²) and CODATA 2022 relativistic wavelengths (presets for `80`, `100`, `200`, and `300 kV`, with live accelerating-voltage readout in `kV`).

In **Powder**, Electron mode exposes a **Thickness** field (in `nm`, `0` = kinematical) applying the **Blackman two-beam** dynamical crystallite-thickness correction *C*(*A*<sub>g</sub>) so strong low-order reflections saturate realistically in nanocrystalline / polycrystalline films.

In **Detector**, Electron mode switches to a thin-foil **Selected Area Electron Diffraction (SAED)** workspace:
- **Camera length:** Defaults to `2500 mm` (remembered separately from X-ray/Neutron distance) so low-angle SAED spots fill the detector with sub-degree reference rings.
- **Zone `[uvw]`:** Align the electron beam along any direct-lattice zone axis (quick presets `[100]`, `[010]`, `[001]`, `[110]`, `[111]` or any custom `[u v w]`). The live **Zone `[…]`** badge in the lower-right corner of the detector updates continuously with crystallographic overbars as you tilt.
- **Dynamical vs. Kinematical & Double diffraction (dashed blue rings):** Toggle between coupled **Dynamical** many-beam Bloch-wave simulation (default) and **Kinematical** thin-foil `sinc²(π t s_g)` intensities. Spots outlined with a **dashed blue circle** (**Double diffraction** below the detector) are **kinematically forbidden reflections** (`|Fₑ|² = 0` due to screw axes or glide planes) that become visible via dynamical multiple scattering through pairs of allowed beams (`g₁ + g₂ = g`, such as `(0 0 2)` on diamond/silicon `[110]`). Switching to **Kinematical** removes all double-diffraction spots immediately, while truly symmetry-forbidden Gjønnes–Moodie reflections (such as `(0 2 0)` on diamond `[001]`) remain dark in both modes.
- **Thickness *t* & Relrod *s*<sub>max</sub>:** Set physical specimen foil thickness *t* (`2–200 nm`, `30 nm` default) and the excitation-error cutoff |*s*<sub>g</sub>| ≤ *s*<sub>max</sub> (`0.002–0.050 Å⁻¹`, `0.020 Å⁻¹` default). Selecting any spot reports its exit-wave intensity (% of incident and % of strongest diffracted beam), signed *s*<sub>g</sub>, two-beam extinction distance *ξ*<sub>g</sub>, and `|Fₑ|²`.
- **Double-tilt `α` & `β` and in-plane rotation `φ`:** Drag directly inside the Detector canvas to pull the Laue circle with your cursor, or use the spring-return **Pad** (2D joystick) / **Sliders** (`°/s` velocity control) and exact **Tilt α** / **Tilt β** fields. Use the matching spring-return **In-plane (`φ`)** velocity slider right below (or type an exact angle in **Beam φ**) to rotate the crystal and diffraction pattern smoothly in the detector plane around the incident electron beam (`−180°` to `+180°`), perpendicular to both tilt directions. **Zero** resets `α`, `β`, and `φ` to `0°`.

### Model limitations

The calculation includes isotropic or anisotropic displacement parameters supplied by the CIF. It omits X-ray anomalous scattering, inelastic absorption potentials, texture, and instrument-specific aberrations. Powder broadening (Gaussian or TCH pseudo-Voigt) is a visual simulation rather than a Rietveld fit.

X-ray Waasmaier–Kirfel form factors require **sin(θ)/λ ≤ 6 Å⁻¹** (Neutron and Lobato–Van Dyck Electron scattering factors have no 6 Å⁻¹ upper cutoff). If that X-ray limit is exceeded, decrease the maximum 2θ or increase the wavelength. If the browser work limit is reached, narrowing the angular range can help.

See [Scientific conventions](./science.md#diffraction) for the structure-factor calculation.

## Explore a single reflection

Open **Reflection** and enter the Miller indices and wavelength to inspect how the atomic layers contribute to the reflection. Like **Powder** and **Detector**, it lives inside the movable **Diffraction** workspace: its title bar moves it, and its launcher, ×, or Escape closes it without changing the main view. On compact screens, use **Crystal**, **Phase sum**, and **Ray paths** to choose the explanation, and expand **Actions** for **Show on detector**. Choose **Show on detector** to follow that same reflection to its predicted spot. The **(hkl)** field here and in Detector accepts compact entries such as `200` for `2 0 0`. Use spaces for multi-digit indices.

<ViewerFigure name="reflection" alt="Reflection explorer showing the selected Miller indices, crystal layers and contributions to the structure factor." />

## Diffraction detector

<ViewerFigure name="detector" alt="Diffraction detector showing the Ewald sphere, the Detector spots tab and crystal rotation controls." />

The Ewald sphere shows the reciprocal lattice, the incident beam and the diffracted beam.

In **Detector**, enter **2 0 0** for periclase and press **Enter** to rotate to the reflection. Step through other crossings with **Previous reflection** and **Next reflection**. Choose **Inspect in 3D** to pin the reflecting `(hkl)` plane family into **Planes** and align the main crystal to the Bragg orientation while keeping the Diffraction workspace open so you can orbit and inspect the plane freely. On phones, switch between **Ewald sphere** and **Detector spots**. In landscape, the controls and diagrams scroll independently. With Powder open, selecting a detector reflection synchronizes the wavelength and extends the plot range if needed to include its powder line.

Geometry edits apply immediately; mounting matrices use **Apply orientation**. Open **Options**, a movable window beside the detector on a wide screen, to change the wavelength, detector distance, or detector shape, import a PONI calibration, or set the specimen orientation and rotation axis.

Under **Options → Rotation-wedge coverage**, set the start and end ω to count discrete crossings on the active detector and export their indices and angles. An optional DAC half-opening filters both incident and outgoing rays through a symmetric double cone aligned with the beam at ω = 0° and rotating with the spindle. Continuously excited indices are excluded from the discrete count.
