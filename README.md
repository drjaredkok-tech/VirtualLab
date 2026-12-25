# Virtual Dissector — Pancreas Specimen Cut-Up Simulator

Interactive, offline-capable 3D WebGL2 UK HPB histopathology cut-up training simulator for pancreaticoduodenectomy (Classical Whipple & PPPD) specimens, grounded in the **RCPath Dataset G091 (Oct 2019 · TNM 9)**.

## Live App
Once GitHub Pages is enabled on `main` (`/ (root)`), the simulator runs directly in the browser at:
**https://drjaredkok-tech.github.io/VirtualLab/**

You can also download and open `index.html` directly in any modern browser with no server or internet connection required.

## Core Training Workflow
- **Specimen Setup & Orientation Landmarks**: Configure procedure (Classical Whipple / PPPD), tumour centre, and tumour size (10–46 mm, dynamically scaling pT stage & RCPath G091 sampling targets), with colour-coded orientation landmarks and non-clipping 3D exploded view.
- **01 Ink**: Fixed-space 3D tissue-dye ink bottles (SMA Red, SMV Blue, Transection Green, Anterior Yellow, Posterior Black; CBD un-inked) with customisable SOP colours, on-board Auto-ink/Check bar, and live G091 ink checklist.
- **02 Slice**:
  - Direct 3D en-face shave zones for surgical transection ends (pancreatic neck, CBD, proximal gastric/duodenal, distal bowel) with wrong-plane collision warnings.
  - Physical 3D PM40 knife for true 1-knife-cut axial bread-slicing with piece permanence, dismissible RCPath G091 "Just so you know" slice-thickness reminder (3–5 mm), Face A / Face B zoom-fade inspection, parallel Slice View with animated thin-cutting, and Tray View with reconstructed 3D picture-in-picture.
- **03 Block**: Opens directly into Slice View for cassette sampling (Sakura Inset Cassette default), sequential block keys (`A1`, `A2`, ...), detachable block tray, Learn & Assessment modes, RCPath G091 proximity-aware core dataset checklist, and formative review with cut-up bench reminders.

## Repository Structure
```text
VirtualLab/
├── index.html          # Self-contained single-file production build (served by GitHub Pages)
├── build.js            # Zero-dependency Node.js bundler & geometry/slicer verifier
└── src/
    ├── index.template.html
    ├── styles.css
    ├── loader.js       # WebGL boot splash
    ├── engine.js       # WebGL2 renderer, mesh decoder, 1-knife-cut & slice engine
    ├── ui.js           # Workflow UI, checklists, cassette & review logic
    └── meshes.raw.js   # Embedded schematic Blender mesh payload
```

## Building from Source
Requires only Node.js (no `npm install` or external packages):

```bash
node build.js
```

This regenerates `index.html` from `src/` and runs basic mesh-decoding, axial-slicer, and exploded-view clearance checks.

## Disclaimer & Feedback
> **Educational simulation only.** Always follow your local laboratory HPB cut-up SOP for inking conventions, frozen sections, lymph node retrieval, and post-treatment specimen handling.

Feedback & suggestions: **drjaredkok@gmail.com**
