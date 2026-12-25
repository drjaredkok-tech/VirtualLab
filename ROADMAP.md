# Virtual Dissector — Full Roadmap & To-Do List

*Last updated: 25 Dec 2026 · Build `v0.8` verified locally in [VirtualLab](file:///D:/VirtualLab/index.html) (ready to push)*

> [!IMPORTANT]
> **MSRA Freeze (`10 Feb 2027`):** Major feature builds stay parked until after MSRA. Only lightweight hygiene (e.g., pushing `v0.7`, reading G091 notes, or locking a consultant reviewer before leaving the programme) should happen before then.

---

## 1. Jared's Personal To-Do List *(Clinician-Builder Order — Own Every Layer)*

1. [ ] **Read & distil RCPath G091 + BDIAP *Approach to Cut-Up* in your own words**
   - Read RCPath G091 (esp. pages 7–9) alongside the **BDIAP Approach to Cut-Up Procedures** and write your own plain-English bench notes, checklist & decision tree *(zero verbatim copy-paste — lets your free version keep a full, legally clean original checklist while an optional future RCPath-licensed edition adds official branding/verbatim tables/Pathology Portal integration)*.
2. [ ] **Lock 1–2 Named Consultant Clinical Reviewers before leaving histopathology**
   - Convert reporting-room access while you're still in the department: ask an HPB consultant who loved the demo to review your G091 checklist & decision checkpoints and be credited as **`Clinical Reviewer — Dr [Name], Consultant HPB Pathologist, [NHS Trust]`** on the Case Briefing card.
3. [ ] **Translate your notes into `Instructional Mode`**
   - Turn your own bench notes into Step 0 → Step 4 guided boxes and short Decision Checkpoints (pot ID/fixation/measurements → orientation → ink → en-face shaves → axial slicing → block sampling).
4. [ ] **Design the deterministic `Report Card` first *(zero AI)***
   - Define exact, auditable rule-based scores per G091 domain (including under-blocking & over-blocking thresholds) so every mark is 100% transparent before an LLM ever touches it.
5. [ ] **Add the `LLM Rubric Scoring` layer** *(~8h syllabus prep: *Clinical rubric grading: HealthBench + MedHELM* [3h] + *Evaluating LLM apps* [5h])*
   - Grade trainee rationales (from under/over-blocking & gold-injected probes) against your deterministic geometry truth.
6. [ ] **Build the `Adaptive Recommendation Engine` in 3 transparent stages *(no black boxes)***

| Stage | Trigger | Engine | ML Prep Needed |
|---|---|---|---|
| **Stage 1** | `0–100 users` *(ship first)* | Transparent **Weighted Mastery Table + `if/else` rules** (skips mastered steps; spawns spicules/satellites for weakest G091 skill) | **None** *(2–3 weekends)* |
| **Stage 2** | `100–2,000+ clean sessions` | **Decision Forest (`Random Forest` / `XGBoost`)** trained on slip-filtered logs — inspect exact feature importances & branches | *StatQuest* (Wk 25) + *Supervised ML* (Wk 26–27) + *Statistical Analysis in Healthcare* (Wk 49–50) |
| **Stage 3** | `10,000+ sessions` *(optional)* | Small **Neural Network** (Deep Knowledge Tracing) — ship *only* if it provably beats Stage 2 | *3Blue1Brown Neural Networks* (Wk 28) → *Karpathy Zero to Hero* (Tier 7) |

---

## 2. Immediate Parked Next Moves *(When You Resume)*

1. [ ] **Push `v0.8` local fixes to GitHub** (`drjaredkok-tech/VirtualLab`) — includes `Virtual Dissector` rebrand, gentle dismissible `"Just so you know"` thickness reminder, restored 3-step `01 Ink` → `02 Slice` → `03 Block`, deterministic JSON Replay fix + floating `#replay-hud`, and Verbeke-inspired procedural WebGL2 anatomical surface textures across all 5 pancreatic surfaces.
2. [ ] **Build `Instructional Mode` (`"It's my first time"`)** — highest-anxiety wedge wired to the Welcome modal.
3. [ ] **Build Robust Portfolio Report Card** + **Rename `Sakura Inset Cassette` → `Standard Inset Cassette (25 × 20 × 3 mm)`**.

---

## 3. Priority Product & Research Backlog

### Competitor Research & Pedagogy
- [ ] **Competitor UX Teardown & Benchmark (`The Specimen Studio` & `Pathology Lab Training`)**
  - Hands-on UX audit of **`The Specimen Studio`** (`thespecimenstudio.app` — test the free interactive 3D breast lumpectomy sample) and **`Pathology Lab Training`** (`pathologylabtraining.co.uk` — Cellular Pathology Bench Simulator).
  - Benchmark onboarding, Step 0 reception/ID checks, tool ergonomics, Watch → Guided → Faded → Assessment scaffolding, decision checkpoints, error tone, and end-of-case report cards.

- [ ] **4-Stage Pedagogical Scaffolding *(Touch Surgery / Specimen Studio Style Walkthrough)***
  - **Clinical Briefing & Case Card *(before touching the board)*:**
    - **Case Vignette** per case (age, sex, presentation, imaging, NAT status, procedure).
    - **Quick Bench Card vs Deep Viva Rationale Toggle** *(Retina Notes–inspired)*: rapid ~100-word cut-up cheat sheet for busy ST2/ST3s alongside expandable deep RCPath G091 / FRCPath viva rationale + original paper links.
    - **G091 Viva Rationale Flashcards *(Quick vs Deep)*:** Interactive flashcard deck testing dataset rules & viva questions (e.g., `<1 mm` vs Anterior breach, un-inked CBD, `F7–F10` proximity vs mandatory `G1–G4`, post-NAT complete response, LN ≥15), with instant flip between **Quick** (1-line bench takeaway) and **Deep** (full FRCPath viva explanation + citation).
    - **Learning Outcomes per Case** (3–4 outcomes mapped to RCPath G091 / ICCR / FRCPath / IBMS DEP).
    - **Ordered Bench Objectives** (Reception & ID → Orientation & Measurements → Inking → En-Face Shaves → Axial Slicing → Block Sampling → Lymph Nodes & Report).
    - **Bench Equipment Strip** (PM40 knife, Scalpel, 5 Tissue-Dye Ink Bottles, Ruler/Probes, Standard Inset Cassette).
    - **Named Clinical Reviewer(s), NHS Institution, Open Peer-Review Callout & References** (RCPath G091, ICCR Pancreas, Verbeke papers + *"Specialist? Spot any cut-up nuances I missed"* peer-review invitation for future organs).
  - **End-to-End Bench Sequence with Decision Checkpoints & Helpful Clinical Text Boxes:**
    - *Clinical **pitfalls & special rules** (`<1 mm` SMA/SMV/Posterior vs Anterior breach-only, un-inked CBD, post-NAT fibrosis, unlabelled pot) live interactively inside Decision Checkpoints rather than static walls of text.*
    - **Step 0 · Specimen Reception & ID Check:** 3-point patient/pot ID vs request form, NAT history, fixation, separately submitted specimens (frozen sections / vascular segments).
    - **Step 1 · Orientation & Macroscopic Measurement:** Orient intact specimen, identify landmarks, record macroscopic dimensions before ink.
    - **Step 2 · Guided Surface Inking (`01 Ink`):** 5-colour SOP inking + margin rule checkpoints.
    - **Step 3 · En-Face Shaves (`Scalpel`) & Axial Slicing (`PM40 Knife`) (`02 Slice`):** Shave surgical ends before slicing + 3–5 mm slice thickness checkpoints.
    - **Step 4 · Block Sampling (`03 Block`) & Documentation:** Cassette selection, proximity-aware `F7–F10` vs mandatory `G1–G4`, LN ≥15 reminder, printable Formative Report Card.
  - **Mode Progression:** `1. Watch / Guided (Instructional)` → `2. Faded (Learn)` → `3. Assessment (Exam + Gold-Injected Checkpoints + UI Slip)`.

- [ ] **Mode × Starting-Point Selector & Progressive Session Launcher *(Zero Button Soup)***
  - **Progressive 2-Step Launch Card (replaces scattered header buttons):**
    1. Pick **1 of 3 modes:** `Guided Walkthrough` (Instructional) · `Free Practice` (Learn) · `Exam / Calibration` (Assessment).
    2. **Smart context strip reveals ONLY what applies:**
       - *Guided:* just `Start from` (`Full Step 0` · `01 Ink` · `02 Slice` · `03 Block`) — no difficulty/AI clutter for nervous ST1s.
       - *Free Practice:* `Start from` pill + compact `Difficulty` dropdown (`Beginner` · `Standard` · `Complex` · `Consultant Exam`).
       - *Exam / Calibration:* single **`✦ AI Daily Drill`** toggle — when **ON**, hides Starting Point & Difficulty because AI auto-skips mastered steps & picks the weakness case; when **OFF**, manual Starting Point + Difficulty appear.
  - **Quiet Preferences (`⚙`) & Post-Case Opt-In:** Keep `Share anonymised error data` off the main screen — show it as a calm 1-line opt-in on the **Report Card** (after they see their clean log) and inside **`⚙ Preferences`** (alongside thickness-tip toggle & reset calibration).

- [ ] **Laboratory Management & Governance Scenarios *(Step 0 & Exam Mode)***
  - **Pot / Request-Form ID Mismatch** (wrong name/NHS number/DOB or unlabelled pot → stop, do NOT cut, quarantine, contact surgical team/consultant, log Datix).
  - **Fixation & Handling Issues** (insufficient/missing formalin, unfixed urgent specimen, leaking pot).
  - **Clinical / Specimen Discrepancies** (missing NAT history, unexpected vascular segment / frozen-section pot, missing orientation sutures).

### Human-Factors Controls, Adaptive AI & Clean Telemetry
- [ ] **Human-Factors Design Controls *(Before Turning On Collective Telemetry)***
  - **En-Face Tool Separation:** Dedicated **Scalpel** bench tool for en-face shaves vs **PM40 Knife** for axial bread-slicing so 3D `✂` rings never collide with knife clicks.
  - **Gold-Injected Rationale Micro-Probes:** Neutral *"Why did you make this cut/block?"* probe triggered on critical errors **and** ~25–30% of correct ("gold") actions + explicit **`UI slip / misclick`** option.
  - **30-Second Pre-Task Controls Calibration:** Quick non-clinical orbit/knife/cassette warm-up before logging Exam Mode telemetry.

- [ ] **Adaptive AI Calibration Mode ("Daily 2-Min Bench Drill") + Parametric Mesh & Opt-In Error Dataset**
  - **Bounded Parametric Mesh Morphing *(Deterministic WebGL2 — Zero Hallucinated Anatomy)*:**
    - **Spiculated / infiltrative tumour tongues** aimed within `<1 mm` of missed margins (SMA/SMV/Posterior).
    - **Satellite lesions / secondary tumour nodules** (triggered if trainees miss multifocal sampling).
    - **Post-NAT pale fibrotic halos** with scattered tiny viable nests.
    - **Dilated CBD / MPD** for ampullary vs distal CBD vs head PDAC primary-site ambiguity.
  - **Difficulty Meter:** `Beginner` · `Standard` · `Complex` · `Consultant Exam`.
  - **Intelligent Block Selection *(Under-Blocking & Over-Blocking Probe)*:** Detects too few cassettes (missed G091 relationships) *and* redundant/excessive overlapping cassettes, prompts for rationale, and logs cleanly.
  - **Loop 1 · Local-First Personal AI Calibration *(100% Offline in Browser)*:** Tracks personal G091 weaknesses locally (`localStorage`, zero data leaves NHS PCs), **automatically skips mastered steps** (e.g. skips inking/slicing when zero calibration errors), serves 1 targeted daily drill, and tracks longitudinal mastery for ARCP/WBPA.
  - **Loop 2 · Separate Opt-In Collective Mistake Dataset:** Explicit separate opt-in toggle (*"Share anonymised cut-up errors to improve training"* — zero PII, stripped of `UI slip` noise) for Day-1 cold-start drills, cohort benchmarking, and publishable UK MedEd/human-factors research.

### Report Card, Exam Cases & Portfolio Publishing
- [ ] **More Robust Report Card**
  - Domain-by-domain formative score (Inking, En-face `A1–A4`, Axial slice quality/thickness, Circumferential `B–E`, Tumour & background `F/G`, cassette efficiency/overlap).
  - Printable/downloadable PDF or structured summary sheet for portfolio/WBPA reflection (with non-clinical training disclaimer).
- [ ] **Exam Mode *(Difficult Real-Life Cases + Rationale)***
  - Curated complex vignettes: post-NAT fibrosis / apparent complete response, SMV/PV sleeve resection, ampullary vs distal CBD vs head PDAC ambiguity, IPMN with focal solid nodule, close `<1 mm` SMA margin, Mirizzi mimic.
  - Blinded cutting & blocking with structured rationale + consultant-grade model answer & debrief.
- [ ] **Instructional / Hand-Holding Mode (`"It's my first time"`)**
  - Guided step-by-step walkthrough with **3D directional guide arrows** *(Exame3D-inspired)* showing exact en-face shave & perpendicular axial slice planes, highlighting landmarks in 3D, teaching why each margin gets its colour, and coaching block selection live.
  - Wire directly to the `Welcome to Virtual Dissector` onboarding selector (`tutorial` / `education` / `explore`).
- [ ] **CSO / Clinical AI Evaluation Substack Essay & Portfolio Entry** *(Draft ready in [substack.md](file:///d:/Users/jared/FrontDoor/front-door/portfolio/drafts/specimen-lab-pancreas/substack.md) — Draft-First Gate)*
  - *"Why Simulation Telemetry Lies: Separating UI Friction from Clinical Error."*

### Growth, SEO, IP Clean-Up & Expansion
- [ ] **Crawlable Landing Section, SEO & Next-Organs Waitlist *(Once Pancreas Vertical Stack Is Polished)***
  - **Crawlable Clinical Landing Section:** Clean Apple-minimalist hero with the live rotating 3D specimen + instant *"Launch 3D Dissection (Free)"* CTA + 3 tight visual beats (`01 Ink` → `02 Slice` → `03 Block`) + full crawlable Clinical Briefing / G091 quick-reference content for Google SEO.
  - **Non-blocking Early-Access Waitlist:** Keep Pancreas 100% free & instant-play; compact 3-field Tally/Google Form (`Email`, `Role`, `Which organ next?`) for PathSoc grant demand proof & organ #2 prioritisation.
  - **SEO & Social Share Polish:** `<meta description>`, Open Graph / LinkedIn card, `LearningResource` / `SoftwareApplication` JSON-LD schema, targeted UK/ICCR clinical keywords.
- [ ] **Commercial / IP Clean-Up & Pricing Hybrid *(Emodynamist-Validated)***
  - Rename `Sakura Inset Cassette` → generic `Standard Inset Cassette (25 × 20 × 3 mm)` before external/commercial release.
  - Position dataset alignment as **RCPath G091 / ICCR-aligned** for clean UK + SEA (Malaysia, Singapore, wider APAC) portability.
  - **Pricing & Reviewer Model:** Keep core **Pancreas** free forever (offline, zero login) + **One-Off Global Trainee Pass (£9.99–£19.99, no subscription fatigue)** for Exam Mode, AI Calibration drills, Report Cards & Multi-Organ Packs (funded with flat £200–£400 one-off clinical reviewer honorariums + credit + free trainee access, keeping 100% IP).
- [ ] **Localisation / Multi-Language Support** *(Hindi, Simplified/Traditional Chinese, Bahasa, etc. — with native-pathologist anatomical QA)*
- [ ] **Multi-Organ Expansion *(Head & Neck + Thoracic — each with a Named Consultant Reviewer)***
  - **Lung** (lobectomy / pneumonectomy — bronchial & vascular margins, PL0–PL3, STAS, LN stations)
  - **Larynx** (total / partial laryngectomy — glottic/supraglottic/subglottic planes, thyroid cartilage invasion, mucosal margins)
  - **Tongue** (hemiglossectomy / glossectomy — radial mucosal & deep intrinsic muscle margins, DOI)
  - **Neck dissection** (Levels I–V oriented LN basin mapping, ENE, SCM/IJV/submandibular gland)

---

## 4. Completed (`v0.1` – `v0.8`)

- [x] Offline WebGL2 3D pancreaticoduodenectomy specimen (Classical Whipple, PPPD, Distal, Total) with zero-overlap exploded view & colour-coded landmarks
- [x] Verbeke-inspired procedural WebGL2 anatomical surface contours & bump-mapped textures on all 5 pancreatic surfaces (cobblestone glistening Anterior, smooth concave SMV groove, craggy shredded SMA uncinate, smooth fibrous Posterior, flat pale Neck cut face with central MPD orifice) + transverse duodenal folds, preserved under departmental ink dyes
- [x] First-load 8×8 Bayer dither masking + springy specimen drop/plop + Welcome modal + pre-begin Specimen Setup & `BEGIN` AI-text reveal
- [x] Fixed-space 3D Tissue-Dye Ink Bottles (`SMA`, `SMV`, `Neck`, `Ant`, `Post`) with customisable SOP colours, on-board Auto-ink bar, un-inked CBD rule & checkerboard laboratory worksheet checklist
- [x] Fixed-space physical 3D PM40 knife (no slider panel) — pick up, drag across specimen, click-to-cut stroke, right-click/`R` 90° flip, cradle set-down
- [x] Restored 3-step **`01 Ink` → `02 Slice` → `03 Block`** workflow (`03 Block` opens directly in Slice View with slice switcher, big `+ Add Block` cassette placement, floating `✓` checklist celebration, and Blocks-only Detach Tray)
- [x] Rebranded UI & docs to **`Virtual Dissector`** + replaced `TOO LARGE!` warning with gentle **`Just so you know`** RCPath G091 thickness reminder + persistent **"Don't show me this again"** tickbox
- [x] Fixed deterministic JSON Replay past `A4` transection (clean `boardSegs`/`nextSliceNum` reset, exact coordinate/rationale restoration, `thin_slice` & `cassette_change` support, and floating live `#replay-hud` over the 3D board)
- [x] RCPath G091 proximity-aware checklist (`F7–F10` N/A when distant; `G1–G4` always sampled to confirm origin)
- [x] Standalone GitHub repo + Pages deployment (`drjaredkok-tech/VirtualLab`, `v0.6` live; `v0.7` built & verified locally)
