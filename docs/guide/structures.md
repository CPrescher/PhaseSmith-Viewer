# Files, structure library, and editing

Use **Library**, **New**, or **Open file** in the upper-right header, above the crystal view. Choose **Open file** for either a CIF or a saved **.psv** project. You can also reopen a project from **⋯ → Open project**.

<ViewerFigure name="file-controls" alt="Library, Open file and project menu controls in the header." />

## Create or edit a structure

Choose **New** in the header to start from a fresh P1 cell, or open **Structure** from the tool rail to inspect and edit the currently loaded crystal:

- **Sites tab**: Displays the asymmetric sites table alongside the pinned **Active-Site Inspector**. Click any row to highlight all symmetry-equivalent copies in 3D and edit its element and valid oxidation state (via the interactive Periodic Table), site label, fractional coordinates (accepting fractions such as `1/3` or `1/4`, plus a hold-and-drag rubberband velocity tuner), occupancy, and isotropic (*B*<sub>iso</sub> / *U*<sub>iso</sub>) or anisotropic (*B*<sub>*ij*</sub> / *U*<sub>*ij*</sub>) thermal parameters. Changes stream live to the 3D view, Interatomic Distances, and Powder diffraction, and integrate with main **Undo / Redo**. Non-standard CIF symmetry settings (such as `C -1` or `Pbnm`) preserve their explicit symmetry operations until you choose a new space group in **Cell & Sym**.
- **Cell & Sym tab**: Rename the structure, load starter templates, choose any of the 230 International Tables space groups (with automatic crystal-system parameter locking), edit unit-cell lengths and angles, or **Export CIF**.
- **CIF tab**: Inspect, edit, apply, or copy the generated CIF text directly.

## Open a structure

Choose **Open file** in the header and select a CIF. The file is read on your device, parsed by the PhaseSmith WebAssembly engine, and expanded using its crystallographic symmetry. If the file contains several data blocks, use the block selector in the header to choose the structure.

A CIF must contain atomic coordinates and a usable cell. A file containing only measured diffraction intensities has no atomic structure to display. Import errors leave the current scene in place.

The reader accepts fractional and Cartesian atom coordinates and common PDBx/mmCIF atom records. Inspect warnings when the CIF contains conflicting symmetry information. Macromolecular models and alternate conformers are shown together; biological assemblies, magnetic moments, and modulations require additional interpretation.

## Choose a library structure

**Library** opens a searchable collection of 52 bundled structures. Search by mineral name, formula, family, or a structure-type alias such as `B1`, `zinc blende`, or `feldspar`. Filter to **Structure types** or **Rock-forming & common minerals**, then select a structure's name to load it.

Each entry provides a reference, source link, and downloadable CIF. The loaded source remains accessible in the viewer header. Formula labels identify the mineral or structure type; the actual CIF retains its reported composition and occupancies.

::: tip Reference structure or teaching model?
Most library entries are reference CIFs from the Crystallography Open Database. Five entries are explicitly labeled **Idealized models**, using AFLOW topologies and rounded cell lengths. The ideal cubic perovskite is a teaching parent structure; orthorhombic CaTiO₃ is a separate mineral reference. Use the entry's source when deciding which is appropriate.
:::

The library is a selected collection, not an exhaustive mineral database. Solid solutions are represented by named members. Some structures lack hydrogen positions; the relevant cards say so.

## Share a starting structure

Direct links open specific entries:

- <a href="../?structure=quartz" target="_blank" rel="noopener">Quartz</a>
- <a href="../?structure=cubic-perovskite" target="_blank" rel="noopener">Ideal cubic perovskite</a>
- <a href="../?example=forsterite" target="_blank" rel="noopener">Forsterite worked example</a>
- <a href="../?example=wollastonite" target="_blank" rel="noopener">Wollastonite worked example</a>

A structure link selects a starting structure. It does **not** encode your current camera, colors, or cutoffs. Share a [`.psv` project](./saving.md#portable-project-files) to transfer those settings.

## Limits and local processing

The importer limits files to 16 MiB, 100 data blocks, 100,000 asymmetric sites, and 200,000 candidate positions before expansion. Displaying a large repeated structure can reach browser memory or graphics limits earlier.

Opening a CIF or project does not upload it. Library files are bundled with the application, but the viewer does not install an offline cache. To work without an internet connection, serve a local build as described in [Development](./development.md).
