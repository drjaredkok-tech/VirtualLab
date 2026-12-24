# VirtualLab — Product Roadmap & To-Do Tracker

*Last updated: 24 Dec 2026 (parked for MSRA / Jeff distribution strategy)*

## Parked Next Move (Remind Jared Next Session!)
1. **Push v0.6 local fixes** (fixed-space 3D bottles & PM40 knife, board Auto-ink bar, checkerboard paper checklist preview, smooth tumour-centre move, larger slice hitbox, `TOO LARGE!` warning) from `D:\VirtualLab` to GitHub (`drjaredkok-tech/VirtualLab`).
2. **Build Instructional Mode (`"It's my first time"`)** — highest-anxiety wedge: guided landmark tour → step-by-step 5-colour inking → en-face shaves → auto-slice walkthrough → guided G091 block sampling.
3. **Build Robust Portfolio Report Card** + **Rename `Sakura Inset Cassette` → `Standard Inset Cassette (25 × 20 × 3 mm)`**.

## Priority Backlog (From Consultant Feedback)
- [ ] **More robust report card**
  - Structured domain-by-domain formative score (Inking accuracy, En-face margins A1–A4, Axial slice quality & thickness compliance, Circumferential margins B–E, Tumour & background F/G completeness, cassette efficiency/overlap).
  - Downloadable/printable PDF or structured summary sheet suitable for portfolio/WBPA reflection (with clear non-clinical training disclaimer).
- [ ] **Exam Mode (Difficult Real-Life Cases + Rationale)**
  - Curated complex case vignettes (e.g., post-neoadjuvant fibrosis/apparent complete response, SMV/portal vein sleeve resection, ampullary vs distal CBD vs head PDAC primary-site ambiguity, IPMN with focal solid nodule, close <1 mm SMA margin).
  - Blinded cutting & blocking with mandatory structured rationale per cassette + consultant-grade model answer & debrief on reveal.
- [ ] **Instructional / Hand-Holding Mode ("It's my first time")**
  - Guided step-by-step walkthrough highlighting each anatomical landmark in 3D, teaching why each margin gets its colour, guiding en-face shaves before bread-slicing, and coaching exact block selection live.
  - Wire directly to the existing `Welcome to Virtual Lab` onboarding selector (`tutorial` / `education` / `explore`).
- [ ] **Commercial / IP Clean-Up**
  - Rename `Sakura Inset Cassette` to generic `Standard Inset Cassette (25 × 20 × 3 mm)` before any commercial/external release.
- [ ] **Multi-Organ Expansion (Head & Neck + Thoracic)**
  - **Lung** (lobectomy / pneumonectomy — bronchial & vascular margins, visceral pleural invasion PL0–PL3, STAS/lymph node stations).
  - **Larynx** (total/partial laryngectomy — glottic/supraglottic/subglottic planes, thyroid cartilage invasion, mucosal margins).
  - **Tongue** (hemiglossectomy / glossectomy — radial mucosal & deep intrinsic muscle margins, depth of invasion DOI).
  - **Neck dissection** (levels I–V oriented lymph node basin mapping, extranodal extension, sternocleidomastoid/IJV/submandibular gland structures).

## Completed (v0.1 – v0.5)
- [x] Offline WebGL2 3D pancreaticoduodenectomy specimen (Classical Whipple, PPPD, Distal, Total) with zero-overlap exploded view & colour-coded landmarks
- [x] First-load 8×8 Bayer dither masking + springy specimen drop/plop + Welcome modal + pre-begin Specimen Setup & `BEGIN` AI-text reveal
- [x] 3D Tissue-Dye Ink Bottles (`SMA`, `SMV`, `Neck`, `Ant`, `Post`) with customisable SOP colours & un-inked CBD rule
- [x] Physical 3D PM40 knife (no slider panel) — pick up, drag across specimen, click-to-cut stroke, right-click/R 90° plane flip, set down on cradle
- [x] Unified `02 Slice & Block` workflow: direct 3D en-face `✂` shave zones + amber wrong-plane warnings, 1-knife-cut bread-slicing, `<1 mm` silent grace cutoff, Face A/B whole-side zoom-fade, Slice View thin-cutting + big `+ Add Block` Sakura cassette placement + floating `✓` checklist celebration
- [x] RCPath G091 proximity-aware checklist (`F7–F10` N/A when distant; `G1–G4` always sampled to confirm origin)
- [x] Standalone GitHub repo + Pages deployment (`drjaredkok-tech/VirtualLab`)
