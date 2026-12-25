// ============================================================
// ui.js — 3-Column Clinical Cut-Up Lab (Specimen Setup + Ink Palette
// with One-Way Lock + Multi-Slice Serial Slicing + En-Face A1-A4 &
// Axial B-G Sampling + Sakura Inset Default + Live G091 Checklists)
// ============================================================

(function () {
  const $ = s => document.querySelector(s);
  const pi = Math.PI;

  const SITES = {
    'Pancreatic head': [-17, 4, 2],
    'Uncinate process': [-2, -16, -5],
    'Ampullary region': [-35, -6, -2],
    'Distal bile duct': [-18, 10, -6],
    'Pancreatic body': [53, 10, 1],
    'Pancreatic tail': [98, 21, -4],
  };

  const VIEWS = {
    '3D': [-0.52, 0.29],
    Coronal: [0, 0],
    Posterior: [pi, 0],
    Sagittal: [-pi / 2, 0],
    Axial: [0, pi / 2],
  };

  // Start full-screen Originkit VectorWordmark Loading splash immediately!
  let onSplashDoneCb = null;
  const bootLoader = startVectorLoadingScreen(() => { if (onSplashDoneCb) onSplashDoneCb(); });

  // Decode meshes one by one across animation frames so the Loading shader stays silky 60fps
  const meshes = {};
  const rawEntries = Object.entries(raw);
  let decodeIdx = 0;

  function bootNextMesh() {
    if (decodeIdx < rawEntries.length) {
      const [key, val] = rawEntries[decodeIdx++];
      const partial = decodeMeshes({ [key]: val });
      partial[key].meshId = decodeIdx;
      meshes[key] = partial[key];
      const pct = Math.round(15 + (decodeIdx / rawEntries.length) * 75);
      bootLoader.setProgress(pct, `Loading ${key} mesh (${decodeIdx}/${rawEntries.length})…`);
      requestAnimationFrame(bootNextMesh);
      return;
    }
    bootLoader.setProgress(95, 'Compiling WebGL2 shaders…');
    requestAnimationFrame(initApp);
  }
  requestAnimationFrame(bootNextMesh);

  function initApp() {
  const canvas = $('#gl');
  const stage = $('#stage');
  let renderer;
  try {
    renderer = createWebGL2Renderer(canvas, meshes);
  } catch (err) {
    bootLoader.finish();
    stage.innerHTML = '<div style="padding:24px;color:#ffdca8"><b>WebGL2 unavailable:</b> ' + err.message + '</div>';
    return;
  }

  // Mutable SOP colour palette (user can customise each margin colour to match local SOP!)
  function makeDefaultSopColors() {
    const m = {};
    SURFACE_REGIONS.forEach(r => { m[r.id] = { hex: r.defaultHex, name: r.defaultName }; });
    return m;
  }

  const state = {
    mode: 1, // 1 = Classical Whipple
    sessionMode: 'learn', // 'learn' | 'assessment'
    phase: 'ink', // 'ink' | 'slice' | 'block' (3-step workflow)
    hideThickReminder: (() => { try { return localStorage.getItem('vd_hide_thick_reminder') === '1'; } catch (_) { return false; } })(),
    preBegin: true, // Hide side panels until user picks Specimen Setup / Landmarks & clicks BEGIN
    onboardingChoice: null, // 'tutorial' | 'education' | 'explore'
    knifeHeld: false, // Physical 3D PM40 knife picked up from bench cradle
    knifeRoll: 0, // Animated 3D knife roll angle (0 = Axial, pi/2 = Sagittal)
    knifeStrokeProg: 0, // 0..1 physical slicing stroke animation through specimen
    knifeStroking: false,
    knifeLateralMm: 0, // Subtle hand-follow lateral offset while dragging 3D knife
    knifeHoverId: 0, // 250 = 3D knife resting, 251 = 3D cradle, 241..245 = 3D ink bottles
    lastKnife3D: null,
    lastBottles3D: null,
    sliceMin: -22,
    sliceMax: 20,
    specimenDrop: { dropY: 165, scale: [1, 1, 1] }, // Parked above frame until dither dissolves -> drops with spring jiggle!
    bottleDrop: [0, 0, 0, 0, 0], // Per-bottle plop-in dropY when entering 01 Ink
    bottleScale: [1, 1, 1, 1, 1], // Per-bottle spring bounce scale
    blockPlacing: false, // Big "+ Add Block" cassette placement active inside Slice View
    blockPosLocked: false, // True once user clicks slice to lock cassette position before Confirm
    siteKey: 'Pancreatic head',
    tumourSizeMm: 22, // 10–46 mm (pT1 <=20, pT2 21–40, pT3 >40)
    gap: 0,
    overlay: false, // Non-translucent solid specimen by default!
    marks: true,
    hintUsed: false,
    reviewRevealed: false,

    // Camera
    yaw: -0.52,
    pitch: 0.29,
    camName: '3D',
    zoom: 1.0,
    pan: [0, 0],
    W: 800,
    H: 600,
    dpr: 1,
    baseScale: 3.5,
    centre: [-14, 7, 0],

    // Landmarks
    items: [],
    selectedPin: 0,

    // Phase 1: 5-colour Ink Palette
    sopColors: makeDefaultSopColors(),
    activeBrushRegion: 3, // default SMA (Red)
    inkHexMap: {}, // regionId -> hex string when painted
    highlightRegion: 0,

    // Phase 2: Unified Segment-Based 1-Knife-Cut Engine + Silent 2.8 mm Residual Grace
    sliceAxis: 'axial',
    slicePos: 10.0,
    nextSliceNum: 1,
    nextSegId: 1,
    boardSegs: [], // active physical pieces currently on the main board (stumps + held/kept slices)
    lastCutCoord: null,
    faceViewMode: null, // null | 'A' | 'B' (controls big bold "← Return to 3D View" button)
    faceRefCoord: null, // plane coord separating Side A vs Side B for whole-half zoom transparency fade
    hoveredPickId: 0, // live GPU-picked segment under cursor in 02 Slice (smart hover!)
    smartMenuSegUid: null, // short-clicked segment showing non-overlapping smart action menu
    parThinPos: null, // knife cut coordinate when thinning a slice inside Parallel Slice Stage
    parallelPieces: null, // animated 2-piece separation inside Slice View when cutting thinner!
    thinAnimInFlight: false,
    pendingThickStow: null, // slice awaiting RCPath G091 thick-slice (>5.5 mm) acknowledgement
    pendingEnFaceCut: null, // pending knife cut awaiting RCPath G091 wrong-plane en-face warning modal
    hoveredShaveKey: null, // en-face surgical end hovered on 3D specimen
    flyingWafer: null, // live 3D shaved en-face wafer gliding down into Block Tray!
    lastBoardPieces: null, // latest rendered board pieces (for GPU pickPieceAt!)
    specimenBBoxCss: null, // live 2D screen bbox of rendered specimen (guarantees popover NEVER overlaps specimen!)
    openCuts: [],
    singleCut: null,
    trimmedVoids: [],
    slices: [], // liberated bread-slices: [{ id:'S1', axis, cutVal, lo, hi, thickness, stowed:false, data, thumb, ringLines }]
    activeSliceId: null,
    heldSliceId: null, // newly liberated slice awaiting Inspect / Keep on board / Move to tray
    parallelSliceId: null, // isolated slice in Parallel Slice Stage
    stowingInFlight: false,
    boardSlicesActive: false, // true when "Move slices to board" has pulled stowed slices back onto the board
    boardPieces: null, // used only during Move-slices-to-board animation
    splitGapMm: 22,
    isolatePiece: null,
    knifeContourLines: null,
    flyingSlab: null,
    trayFocusMode: false,
    traySelectedSliceId: null,
    pipHoveredSliceId: null,
    pendingReset: null,

    // Phase 3: Blocks (En-face A1-A4 + Serial Slice Face B-G)
    blockSource: 'enface', // 'enface' | sliceId ('S1'..)
    cassetteKey: 'sakura_inset',
    cassetteLocked: true,
    blocks: [],
    groupCounters: {},
    selectedBlockId: null,
    draft: {
      sliceId: null,
      face: 'S1-B',
      centreUVmm: [-12, -2],
      sizeMm: [18, 12, 3],
      rotationDeg: 0,
    },

    // Undo + Event Log + Replay
    undoStack: [],
    events: [],
    replaying: false,
    replayIdx: 0,
    replayTimer: null,
    popoutWin: null,
  };

  let drawPending = false;
  function scheduleRender() {
    if (!drawPending) {
      drawPending = true;
      requestAnimationFrame(renderFrame);
    }
  }

  // AffectUI ai-answer word-by-word blur-in streaming text reveal (38 wps, 420ms blur(3px)->none)
  const activeStreams = new WeakMap();
  const SPARKLE_SVG = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path class="sp-big" d="M6.5 1.5l1.3 3.7L11.5 6.5 7.8 7.8 6.5 11.5 5.2 7.8 1.5 6.5 5.2 5.2z"/><path class="sp-sm" d="M12.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></svg>`;
  function streamAffectText(el, text, opts = {}) {
    if (!el) return;
    const prev = activeStreams.get(el);
    if (prev) clearInterval(prev);
    const str = String(text || '');
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const speedWps = opts.speed || 38;
    const statusLabel = opts.status || null;
    if (reduced || !str.trim()) {
      el.textContent = str;
      return;
    }
    el.innerHTML = '';
    let statusEl = null;
    if (statusLabel) {
      statusEl = document.createElement('div');
      statusEl.className = 'ansc-status';
      statusEl.innerHTML = `${SPARKLE_SVG}<span class="ansc-shimmer" data-text="${statusLabel}">${statusLabel}</span>`;
      el.append(statusEl);
    }
    const body = document.createElement('span');
    el.append(body);
    const caret = document.createElement('span');
    caret.className = 'ansc-caret';
    body.append(caret);

    const words = str.split(/(\s+)/).filter(Boolean);
    let idx = 0;
    const stepMs = Math.max(16, Math.round(1000 / speedWps));
    const timer = setInterval(() => {
      // Emit 1 word + its trailing space together so cadence matches ~38 wps
      let chunk = words[idx++] || '';
      if (idx < words.length && /^\s+$/.test(words[idx])) chunk += words[idx++];
      if (chunk) {
        const sp = document.createElement('span');
        sp.className = 'ansc-w';
        sp.textContent = chunk;
        body.insertBefore(sp, caret);
      }
      if (idx >= words.length) {
        clearInterval(timer);
        activeStreams.delete(el);
        caret.remove();
        if (statusEl && opts.doneLabel) {
          statusEl.innerHTML = `${SPARKLE_SVG}<span>${opts.doneLabel}</span>`;
        } else if (statusEl) {
          statusEl.remove();
        }
      }
    }, stepMs);
    activeStreams.set(el, timer);
  }

  // Springy Specimen Drop + Biological Jiggle ("plop!") from above the cutting board
  let plopRaf = 0;
  function triggerSpecimenPlop(onSettled) {
    if (plopRaf) cancelAnimationFrame(plopRaf);
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      state.specimenDrop = { dropY: 0, scale: [1, 1, 1] };
      scheduleRender();
      if (onSettled) onSettled();
      return;
    }
    const dropDur = 270;
    const jiggleDur = 520;
    const totalDur = dropDur + jiggleDur;
    const t0 = performance.now();
    state.specimenDrop = { dropY: 150, scale: [0.94, 1.09, 0.94] };
    scheduleRender();
    const tick = now => {
      const el = now - t0;
      if (el < dropDur) {
        const u = el / dropDur;
        const easeIn = u * u * u;
        state.specimenDrop = {
          dropY: 150 * (1 - easeIn),
          scale: [0.94 + 0.04 * u, 1.09 - 0.06 * u, 0.94 + 0.04 * u],
        };
      } else if (el < totalDur) {
        const v = (el - dropDur) / jiggleDur;
        // Damped biological squash-and-bounce jiggle on impact!
        const damp = Math.exp(-v * 5.2);
        const osc = Math.sin(v * Math.PI * 3.2);
        const squashY = 1 - 0.19 * damp * osc;
        const squashXZ = 1 + 0.13 * damp * osc;
        const hopY = Math.max(0, -osc) * 5.5 * damp;
        state.specimenDrop = {
          dropY: hopY,
          scale: [squashXZ, squashY, squashXZ],
        };
      } else {
        state.specimenDrop = { dropY: 0, scale: [1, 1, 1] };
        plopRaf = 0;
        scheduleRender();
        if (onSettled) onSettled();
        return;
      }
      scheduleRender();
      plopRaf = requestAnimationFrame(tick);
    };
    plopRaf = requestAnimationFrame(tick);
  }

  // First-load 8x8 Bayer Ordered-Dither Dissolve (masks loading cleanly -> reveals empty board -> specimen plops down!)
  function playBoardDitherReveal(onRevealSpecimen, onComplete) {
    const dCanvas = $('#board-dither-canvas');
    if (!dCanvas) { if (onRevealSpecimen) onRevealSpecimen(); if (onComplete) onComplete(); return; }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      dCanvas.classList.remove('active');
      if (onRevealSpecimen) onRevealSpecimen();
      if (onComplete) onComplete();
      return;
    }

    const rect = stage.getBoundingClientRect();
    const cell = 3;
    const bw = Math.max(48, Math.ceil(rect.width / cell));
    const bh = Math.max(36, Math.ceil(rect.height / cell));
    dCanvas.width = bw;
    dCanvas.height = bh;
    const ctx = dCanvas.getContext('2d');
    if (!ctx) { dCanvas.classList.remove('active'); if (onRevealSpecimen) onRevealSpecimen(); if (onComplete) onComplete(); return; }

    const B8 = [
       0, 32,  8, 40,  2, 34, 10, 42,
      48, 16, 56, 24, 50, 18, 58, 26,
      12, 44,  4, 36, 14, 46,  6, 38,
      60, 28, 52, 20, 62, 30, 54, 22,
       3, 35, 11, 43,  1, 33,  9, 41,
      51, 19, 59, 27, 49, 17, 57, 25,
      15, 47,  7, 39, 13, 45,  5, 37,
      63, 31, 55, 23, 61, 29, 53, 21,
    ];
    const img = ctx.createImageData(bw, bh);
    const data = img.data;
    dCanvas.classList.add('active', 'dissolving');

    const dur = 1000;
    const t0 = performance.now();
    let specFired = false;

    function tick(now) {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 2.1);
      const thresh = ease * 1.18;

      for (let y = 0; y < bh; y++) {
        const yOff = (y & 7) << 3;
        const ny = (y / bh) - 0.5;
        for (let x = 0; x < bw; x++) {
          const idx = (y * bw + x) << 2;
          const bayer = B8[yOff + (x & 7)] / 64;
          const nx = (x / bw) - 0.5;
          const rad = Math.hypot(nx, ny) * 0.42;
          const v = bayer * 0.78 + rad;

          if (v < thresh - 0.14) {
            data[idx + 3] = 0;
          } else if (v < thresh - 0.04) {
            data[idx] = 234; data[idx + 1] = 255; data[idx + 2] = 148; data[idx + 3] = 230;
          } else if (v < thresh + 0.06) {
            data[idx] = 148; data[idx + 1] = 255; data[idx + 2] = 175; data[idx + 3] = 225;
          } else {
            data[idx] = 0; data[idx + 1] = 12; data[idx + 2] = 56; data[idx + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);

      if (p >= 0.55 && !specFired) {
        specFired = true;
        if (onRevealSpecimen) onRevealSpecimen();
      }
      if (p < 1) {
        requestAnimationFrame(tick);
      } else {
        dCanvas.classList.remove('active', 'dissolving');
        ctx.clearRect(0, 0, bw, bh);
        if (onComplete) onComplete();
      }
    }
    requestAnimationFrame(tick);
  }

  // Gentle smooth CSS entrance transition
  function smoothReveal(el) {
    if (!el) return;
    el.classList.remove('smooth-in');
    void el.offsetWidth;
    el.classList.add('smooth-in');
  }

  // Smooth animated camera rotation + optional zoom (e.g. Face A/B starts solid -> zooms in -> opposite side fades to 100% transparent!)
  let camAnimRaf = 0;
  function animateCameraTo(targetYaw, targetPitch, dur = 420, targetZoom = null) {
    if (camAnimRaf) cancelAnimationFrame(camAnimRaf);
    const y0 = state.yaw, p0 = state.pitch, z0 = state.zoom;
    const hasZoom = targetZoom !== null && targetZoom !== undefined;
    const dz = hasZoom ? targetZoom - z0 : 0;
    // Shortest angular path for yaw
    let dy = ((targetYaw - y0 + pi) % (2 * pi)) - pi;
    if (dy < -pi) dy += 2 * pi;
    const dp = targetPitch - p0;
    if (Math.abs(dy) < 0.005 && Math.abs(dp) < 0.005 && Math.abs(dz) < 0.005) {
      state.yaw = targetYaw; state.pitch = targetPitch;
      if (hasZoom) state.zoom = targetZoom;
      scheduleRender();
      return;
    }
    const t0 = performance.now();
    const tick = now => {
      const t = Math.min(1, (now - t0) / dur);
      // When zooming IN toward Face A/B: rotate to align in first 45% while solid, then zoom in & dissolve opposing half smoothly!
      const rotT = dz > 0 ? Math.min(1, t / 0.55) : t;
      const rotEase = 1 - Math.pow(1 - rotT, 3);
      state.yaw = y0 + dy * rotEase;
      state.pitch = p0 + dp * rotEase;
      if (hasZoom) {
        const zT = dz > 0 ? Math.max(0, (t - 0.25) / 0.75) : t;
        const zEase = zT < 0.5 ? 2 * zT * zT : 1 - Math.pow(-2 * zT + 2, 2) / 2;
        state.zoom = z0 + dz * zEase;
      }
      scheduleRender();
      if (t < 1) camAnimRaf = requestAnimationFrame(tick);
      else camAnimRaf = 0;
    };
    camAnimRaf = requestAnimationFrame(tick);
  }

  // Compute dynamic Face A / Face B opacity based on camera alignment + zoom proximity:
  // Starts 100% solid (zoom <= 1.06), then as camera zooms in close (1.06 -> 1.42), ENTIRE opposing half fades linearly to 0.0 (100% transparent)!
  function computeFaceFadeAlphas(axis) {
    const dot = axis === 'axial'
      ? Math.sin(state.pitch)
      : -Math.sin(state.yaw) * Math.cos(state.pitch);
    const zoomFactor = Math.max(0, Math.min(1, (state.zoom - 1.06) / 0.36));
    const alignB = Math.max(0, Math.min(1, (dot - 0.50) / 0.36));
    const alignA = Math.max(0, Math.min(1, (-dot - 0.50) / 0.36));
    return {
      faceFadeA: Math.max(0, Math.min(1, 1 - alignB * zoomFactor)),
      faceFadeB: Math.max(0, Math.min(1, 1 - alignA * zoomFactor)),
    };
  }

  // Smooth Astrobot-style 3D specimen split open animation (1350ms, smooth ease-in-out)
  let splitAnimRaf = 0;
  function animateAstrobotSplit(targetGapMm) {
    if (splitAnimRaf) cancelAnimationFrame(splitAnimRaf);
    const start = performance.now();
    const dur = 1350;
    const from = 1;
    const to = targetGapMm || 22;
    const tick = now => {
      const t = Math.min(1, (now - start) / dur);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      state.splitGapMm = from + (to - from) * ease;
      scheduleRender();
      if (t < 1) splitAnimRaf = requestAnimationFrame(tick);
      else splitAnimRaf = 0;
    };
    splitAnimRaf = requestAnimationFrame(tick);
  }

  function logEvent(action, payload) {
    if (state.replaying) return;
    state.events.push(Object.assign({
      case: 'synthetic-01',
      dataset: 'RCPath-G091-Oct2019-TNM9',
      version: '0.3',
      t: Math.round(performance.now()),
      action,
    }, payload, { mode: state.sessionMode, hintUsed: state.hintUsed }));
    updateLogUI();
  }

  function pushUndo(label, undoFn, meta) {
    if (state.replaying) return;
    state.undoStack.push({ label, undoFn, meta: meta || {} });
    $('#btn-undo').disabled = false;
  }

  function performUndo() {
    const entry = state.undoStack.pop();
    if (!entry) return;
    entry.undoFn();
    logEvent('undo', Object.assign({ undone: entry.label }, entry.meta));
    $('#btn-undo').disabled = state.undoStack.length === 0;
    syncAllUI();
    scheduleRender();
  }

  function getProcedureFlags() {
    const m = state.mode;
    return { head: m !== 2, body: m >= 2, classic: m === 1 };
  }

  function getActiveDrawList() {
    const { head, body, classic } = getProcedureFlags();
    const list = [];
    if (head) list.push('Head', classic ? 'Classical' : 'Duodenum', 'CBD', 'Duct');
    if (body) list.push('Body', 'Spleen', 'TailDuct');
    list.push('Lesion');
    return list;
  }

  // Clean non-clipping 3D exploded-view vectors with generous travel distance
  function getPartsOffset() {
    const g = state.gap / 100;
    const { head, body } = getProcedureFlags();
    const pos = SITES[state.siteKey] || SITES['Pancreatic head'];

    let bowel, headOff, cbdOff, ductOff, bodyOff, tailDuctOff, spleenOff, lesionOff;
    if (head && !body) {
      // Classical Whipple & PPPD: radial non-clipping 3D explosion
      bowel = [-78 * g, -18 * g, -10 * g];
      headOff = [24 * g, -6 * g, 0];
      cbdOff = [12 * g, 66 * g, -16 * g];
      ductOff = [24 * g, -6 * g, 38 * g];
      bodyOff = [0, 0, 0];
      tailDuctOff = [0, 0, 0];
      spleenOff = [0, 0, 0];
      // Pop lesion cleanly away from its host organ with zero overlap
      if (state.siteKey === 'Ampullary region') lesionOff = [pos[0] + bowel[0] - 26 * g, pos[1] + bowel[1] - 22 * g, pos[2] + 34 * g];
      else if (state.siteKey === 'Distal bile duct') lesionOff = [pos[0] + cbdOff[0] + 28 * g, pos[1] + cbdOff[1] + 6 * g, pos[2] + cbdOff[2] + 24 * g];
      else lesionOff = [pos[0] + headOff[0] + 8 * g, pos[1] + headOff[1] - 46 * g, pos[2] + 34 * g];
    } else if (!head && body) {
      // Distal pancreatectomy: Body left, Spleen far right, TailDuct superior-anterior, Lesion inferior-anterior
      bowel = [0, 0, 0];
      headOff = [0, 0, 0];
      cbdOff = [0, 0, 0];
      ductOff = [0, 0, 0];
      bodyOff = [-26 * g, 0, 0];
      tailDuctOff = [-26 * g, 46 * g, 28 * g];
      spleenOff = [64 * g, 8 * g, -10 * g];
      lesionOff = [pos[0] + bodyOff[0], pos[1] - 46 * g, pos[2] + 32 * g];
    } else {
      // Total pancreatectomy: full linear + 3D radial explosion across all 8 components
      bowel = [-88 * g, -18 * g, -10 * g];
      headOff = [-10 * g, -8 * g, 0];
      cbdOff = [-16 * g, 68 * g, -16 * g];
      ductOff = [-10 * g, -8 * g, 38 * g];
      bodyOff = [42 * g, 4 * g, 0];
      tailDuctOff = [42 * g, 48 * g, 28 * g];
      spleenOff = [116 * g, 12 * g, -10 * g];
      if (pos[0] > 14) lesionOff = [pos[0] + bodyOff[0], pos[1] + bodyOff[1] - 46 * g, pos[2] + 32 * g];
      else if (state.siteKey === 'Ampullary region') lesionOff = [pos[0] + bowel[0] - 24 * g, pos[1] + bowel[1] - 20 * g, pos[2] + 34 * g];
      else if (state.siteKey === 'Distal bile duct') lesionOff = [pos[0] + cbdOff[0] + 26 * g, pos[1] + cbdOff[1] + 6 * g, pos[2] + cbdOff[2] + 24 * g];
      else lesionOff = [pos[0] + headOff[0] + 6 * g, pos[1] + headOff[1] - 46 * g, pos[2] + 34 * g];
    }

    return {
      Head: headOff, Body: bodyOff, Classical: bowel, Duodenum: bowel,
      CBD: cbdOff, Duct: ductOff, TailDuct: tailDuctOff, Spleen: spleenOff,
      Lesion: lesionOff,
    };
  }

  function buildExplodeGuides(partsOffset, drawList) {
    if (state.gap <= 0 || getActiveSlice()) return null;
    const verts = [];
    const posSite = SITES[state.siteKey] || SITES['Pancreatic head'];
    for (const key of drawList) {
      if (key === 'Lesion' && !isOverlayAllowed()) continue;
      if ((key === 'Duct' || key === 'TailDuct') && !isOverlayAllowed()) continue;
      const m = meshes[key];
      const o = partsOffset[key];
      const home = key === 'Lesion' ? posSite : m.centroid;
      const dest = key === 'Lesion' ? o : [m.centroid[0] + o[0], m.centroid[1] + o[1], m.centroid[2] + o[2]];
      const dist = Math.hypot(dest[0] - home[0], dest[1] - home[1], dest[2] - home[2]);
      if (dist < 2) continue;
      // Dashed 3D guide line from anatomical origin to exploded position
      const segs = Math.max(4, Math.round(dist / 6));
      for (let i = 0; i < segs; i += 2) {
        const t0 = i / segs, t1 = Math.min(1, (i + 1) / segs);
        verts.push(
          home[0] + (dest[0] - home[0]) * t0, home[1] + (dest[1] - home[1]) * t0, home[2] + (dest[2] - home[2]) * t0,
          home[0] + (dest[0] - home[0]) * t1, home[1] + (dest[1] - home[1]) * t1, home[2] + (dest[2] - home[2]) * t1
        );
      }
    }
    return verts.length ? new Float32Array(verts) : null;
  }

  function getTumourStagingInfo(mm) {
    const sz = mm !== undefined ? mm : state.tumourSizeMm;
    if (sz <= 20) return { stage: 'pT1', targetBlocks: 2, note: `RCPath G091: extensive sampling (no rigid per-cm rule; pT1 ≤20 mm → embed whole lesion, aim ≥2 tumour blocks).` };
    if (sz <= 40) return { stage: 'pT2', targetBlocks: 4, note: `RCPath G091: extensive sampling (no rigid per-cm rule; pT2 21–40 mm → aim ≥4 mapped tumour blocks).` };
    return { stage: 'pT3', targetBlocks: 6, note: `RCPath G091: extensive sampling (no rigid per-cm rule; pT3 >40 mm → aim ≥6 blocks across max dimension & margins).` };
  }

  function getLesionScale() {
    const base = (state.siteKey.includes('region') || state.siteKey.includes('bile')) ? 0.57 : 0.92;
    return base * (state.tumourSizeMm / 22);
  }

  function isOverlayAllowed() {
    if (state.sessionMode === 'assessment' && !state.reviewRevealed) return false;
    return state.overlay;
  }

  function isPinsAllowed() {
    if (state.sessionMode === 'assessment' && !state.reviewRevealed) return false;
    // Show orientation pins on intact specimen views (hide during focused cut-face inspection)
    return state.marks && !getActiveSlice();
  }

  function getActiveSlice() {
    if (!state.activeSliceId) return null;
    return state.slices.find(s => s.id === state.activeSliceId) || null;
  }

  function projectPoint(x, y, z) {
    const A = Math.cos(state.yaw), B = Math.sin(state.yaw), C = Math.cos(state.pitch), D = Math.sin(state.pitch);
    const dx = x - state.centre[0], dy = y - state.centre[1], dz = z - state.centre[2];
    const q = dz * A - dx * B;
    const vx = dx * A + dz * B;
    const vy = dy * C - D * q;
    const vz = dy * D + q * C;
    const sc = state.baseScale * state.zoom;
    return [state.W * 0.5 + vx * sc + state.pan[0], state.H * 0.5 - (vy * sc + state.pan[1]), vz];
  }

  function screenToCutFaceUV(cssX, cssY, sliceObj, faceName) {
    if (!sliceObj || !sliceObj.data) return null;
    const rect = canvas.getBoundingClientRect();
    const px = cssX * (state.W / rect.width), py = cssY * (state.H / rect.height);
    const sc = state.baseScale * state.zoom;
    const vx = (px - state.W * 0.5 - state.pan[0]) / sc;
    const vy = (state.H * 0.5 - py - state.pan[1]) / sc;
    const A = Math.cos(state.yaw), B = Math.sin(state.yaw), C = Math.cos(state.pitch), D = Math.sin(state.pitch);
    const facePiece = faceName.endsWith('-A') ? 'A' : 'B';
    const inParallel = state.parallelSliceId === sliceObj.id;
    let planeWorldCoord, shift;
    if (inParallel) {
      shift = sliceObj.axis === 'axial'
        ? [0, state.centre[1] - sliceObj.cutVal, 0]
        : [state.centre[0] - sliceObj.cutVal, 0, 0];
      planeWorldCoord = (facePiece === 'B' ? sliceObj.hi : sliceObj.lo) + (sliceObj.axis === 'axial' ? shift[1] : shift[0]);
    } else {
      const g = state.splitGapMm;
      shift = sliceObj.axis === 'axial'
        ? (facePiece === 'A' ? [0, g, 0] : [0, -g, 0])
        : (facePiece === 'A' ? [g, 0, 0] : [-g, 0, 0]);
      planeWorldCoord = (facePiece === 'A' ? sliceObj.hi : sliceObj.lo) + (sliceObj.axis === 'axial' ? shift[1] : shift[0]);
    }

    if (sliceObj.axis === 'axial') {
      if (Math.abs(D) < 0.08) return null;
      const dy = planeWorldCoord - state.centre[1];
      const vz = (dy - C * vy) / D;
      const dx = A * vx + B * D * vy - B * C * vz;
      const dz = B * vx - A * D * vy + A * C * vz;
      return [dx + state.centre[0] - shift[0], dz + state.centre[2] - shift[2]];
    }
    if (Math.abs(B * C) < 0.08) return null;
    const dx = planeWorldCoord - state.centre[0];
    const vz = (dx - A * vx - B * D * vy) / (-B * C);
    const dy = C * vy + D * vz;
    const dz = B * vx - A * D * vy + A * C * vz;
    return [dz + state.centre[2] - shift[2], dy + state.centre[1] - shift[1]];
  }

  function computeBaseFit(partsOffset) {
    const drawList = getActiveDrawList().filter(k => (k === 'Lesion' || k === 'Duct' || k === 'TailDuct') ? isOverlayAllowed() : true);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
    const rLes = getLesionScale();
    for (const key of drawList) {
      const m = meshes[key], o = partsOffset[key], r = key === 'Lesion' ? rLes : 1;
      if (m.min[0] * r + o[0] < minX) minX = m.min[0] * r + o[0];
      if (m.max[0] * r + o[0] > maxX) maxX = m.max[0] * r + o[0];
      if (m.min[1] * r + o[1] < minY) minY = m.min[1] * r + o[1];
      if (m.max[1] * r + o[1] > maxY) maxY = m.max[1] * r + o[1];
      if (m.min[2] * r + o[2] < minZ) minZ = m.min[2] * r + o[2];
      if (m.max[2] * r + o[2] > maxZ) maxZ = m.max[2] * r + o[2];
    }
    // Dynamic 3D centre keeps exploded view cleanly centered with zero edge clipping
    state.centre = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];

    const A = Math.cos(state.yaw), B = Math.sin(state.yaw), C = Math.cos(state.pitch), D = Math.sin(state.pitch);
    let maxVx = 1, maxVy = 1;
    const maxSegSpread = state.boardSegs.reduce((mx, s) => Math.max(mx, Math.hypot(s.shift[0], s.shift[1])), 0);
    const splitExtra = state.boardSlicesActive
      ? Math.min(58, (state.slices.filter(s => s.stowed).length + 2) * 7.5)
      : (maxSegSpread > 1 ? Math.min(44, maxSegSpread * 1.15) : (getActiveSlice() ? state.splitGapMm : 0));
    for (const key of drawList) {
      const p = meshes[key].pos, o = partsOffset[key], r = key === 'Lesion' ? rLes : 1;
      for (let i = 0; i < p.length; i += 24) {
        const dx = p[i] * r + o[0] - state.centre[0];
        const dy = p[i + 1] * r + o[1] - state.centre[1];
        const dz = p[i + 2] * r + o[2] - state.centre[2];
        const q = dz * A - dx * B;
        const vx = Math.abs(dx * A + dz * B), vy = Math.abs(dy * C - D * q);
        if (vx > maxVx) maxVx = vx;
        if (vy > maxVy) maxVy = vy;
      }
    }
    const availW = Math.max(80, state.W * 0.5 - 28 * state.dpr);
    const availH = Math.max(80, state.H * 0.5 - 66 * state.dpr);
    state.baseScale = Math.min(availW / (maxVx + splitExtra * 0.45), availH / (maxVy + splitExtra * 0.55));
  }

  // En-face transection margin definitions (A1-A4) with 3D anatomical end coordinates & wrong-plane collision zones!
  function getEnFaceSpecs() {
    const { head, classic } = getProcedureFlags();
    const specs = [];
    if (state.mode !== 3) {
      specs.push({
        code: 'A1', key: 'A1_neck', label: 'Pancreatic neck margin', short: 'Pancreatic neck',
        method: 'En face (duct + surrounding soft tissue)',
        angle: state.mode === 2 ? [1.33, 0.17] : [-1.23, 0.16],
        accent: state.sopColors[4].hex,
        partKey: state.mode === 2 ? 'Body' : 'Head',
        pt: state.mode === 2 ? [14, 9, 4] : [14, 7, 2],
        normal: state.mode === 2 ? [-1, 0, 0] : [1, 0, 0],
        radius: 8.5,
        isThreatened: (axis, c) => axis === 'axial' ? (c >= -7 && c <= 19) : (state.mode === 2 && c >= 11 && c <= 23),
      });
    }
    if (head) {
      specs.push({
        code: 'A2', key: 'A2_cbd', label: 'Common bile duct (CBD) margin', short: 'CBD end',
        method: 'En face (duct + surrounding connective tissue)',
        angle: [-0.3, 1.01], accent: '#84cc16',
        partKey: 'CBD',
        pt: [-7, 46, -7],
        normal: [0, 1, 0],
        radius: 4.5,
        isThreatened: (axis, c) => axis === 'sagittal' ? (c >= -15 && c <= 1) : (c >= 16),
      });
      specs.push({
        code: 'A3', key: 'A3_prox',
        label: classic ? 'Proximal gastric margin' : 'Proximal duodenal margin',
        short: classic ? 'Gastric end' : 'Prox. duod.',
        method: 'En face', angle: [-0.93, 0.36], accent: '#d97770',
        partKey: classic ? 'Classical' : 'Duodenum',
        pt: classic ? [29, 45, 1] : [-15, 36, 2],
        normal: classic ? [0.32, 0.92, 0.2] : [0, 1, 0],
        radius: classic ? 13.5 : 10.5,
        isThreatened: (axis, c) => axis === 'sagittal' ? (classic ? (c >= 10 && c <= 38) : (c >= -30 && c <= 0)) : (c >= 18),
      });
      specs.push({
        code: 'A4', key: 'A4_dist', label: 'Distal jejunal / bowel margin', short: 'Distal bowel',
        method: 'En face', angle: [-0.84, -0.47], accent: '#d97770',
        partKey: classic ? 'Classical' : 'Duodenum',
        pt: [23, -33, -6],
        normal: [0.55, -0.82, -0.15],
        radius: 10.5,
        isThreatened: (axis, c) => axis === 'sagittal' ? (c >= 8 && c <= 34) : (c <= -16),
      });
    }
    return specs;
  }

  function getUnsampledEnFaceSpecs() {
    return getEnFaceSpecs().filter(sp => !state.blocks.some(b => b.enFaceKey === sp.key));
  }

  function getThreatenedEnFaceSpecs(axis, cutVal) {
    return getUnsampledEnFaceSpecs().filter(sp => sp.isThreatened && sp.isThreatened(axis, cutVal));
  }

  // Orthonormal basis (u, v) perpendicular to unit normal n
  function basisForNormal(n) {
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    const nx = n[0] / len, ny = n[1] / len, nz = n[2] / len;
    const ref = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let ux = ny * ref[2] - nz * ref[1], uy = nz * ref[0] - nx * ref[2], uz = nx * ref[1] - ny * ref[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    return { n: [nx, ny, nz], u: [ux, uy, uz], v: [vx, vy, vz] };
  }

  function build3DShaveRingVerts(pt, normal, radius, shift) {
    const { u, v } = basisForNormal(normal);
    const sx = shift[0], sy = shift[1], sz = shift[2];
    const segs = 28;
    const out = [];
    for (let i = 0; i < segs; i += 2) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0) * radius, s0 = Math.sin(a0) * radius;
      const c1 = Math.cos(a1) * radius, s1 = Math.sin(a1) * radius;
      out.push(
        pt[0] + sx + u[0] * c0 + v[0] * s0, pt[1] + sy + u[1] * c0 + v[1] * s0, pt[2] + sz + u[2] * c0 + v[2] * s0,
        pt[0] + sx + u[0] * c1 + v[0] * s1, pt[1] + sy + u[1] * c1 + v[1] * s1, pt[2] + sz + u[2] * c1 + v[2] * s1
      );
    }
    return new Float32Array(out);
  }

  function build3DWaferMesh(pt, normal, radius, shift, scale) {
    const { u, v } = basisForNormal(normal);
    const cx = pt[0] + shift[0], cy = pt[1] + shift[1], cz = pt[2] + shift[2];
    const r = radius * scale;
    const segs = 24;
    const tris = [], rim = [];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const p0 = [cx + (u[0] * Math.cos(a0) + v[0] * Math.sin(a0)) * r, cy + (u[1] * Math.cos(a0) + v[1] * Math.sin(a0)) * r, cz + (u[2] * Math.cos(a0) + v[2] * Math.sin(a0)) * r];
      const p1 = [cx + (u[0] * Math.cos(a1) + v[0] * Math.sin(a1)) * r, cy + (u[1] * Math.cos(a1) + v[1] * Math.sin(a1)) * r, cz + (u[2] * Math.cos(a1) + v[2] * Math.sin(a1)) * r];
      tris.push(cx, cy, cz, ...p0, ...p1);
      rim.push(...p0, ...p1);
    }
    return { tris: new Float32Array(tris), rim: new Float32Array(rim) };
  }

  function getEndShiftOnBoard(sp) {
    if (!state.boardSegs.length) return [0, 0, 0];
    const coord = state.boardSegs[0].axis === 'axial' ? sp.pt[1] : sp.pt[0];
    const host = state.boardSegs.find(s => coord >= s.lo - 0.5 && coord <= s.hi + 0.5);
    return host ? host.shift : [0, 0, 0];
  }

  let waferAnimRaf = 0;
  function shaveEnFaceEnd(spec, onDone) {
    if (!spec) return;
    if (state.blocks.some(b => b.enFaceKey === spec.key)) { if (onDone) onDone(); return; }
    if (waferAnimRaf) cancelAnimationFrame(waferAnimRaf);
    state.hoveredShaveKey = null;
    const baseShift = getEndShiftOnBoard(spec);
    const { n } = basisForNormal(spec.normal);
    const rgb = hexToRgb01(spec.accent || '#34d399');
    const trayVec = viewVecToWorld(0, -112, 16);

    const t0 = performance.now();
    const dur = 740;
    const tick = now => {
      const t = Math.min(1, (now - t0) / dur);
      // Stage 1 (0..0.36): crisp en-face wafer shaves outward along surgical end normal (+12 mm)
      const popT = Math.min(1, t / 0.36);
      const popE = 1 - Math.pow(1 - popT, 3);
      // Stage 2 (0.36..1.0): wafer glides smoothly down into the Block Tray while shrinking!
      const flyT = Math.max(0, (t - 0.36) / 0.64);
      const flyE = flyT < 0.5 ? 4 * flyT * flyT * flyT : 1 - Math.pow(-2 * flyT + 2, 3) / 2;

      const curShift = [
        baseShift[0] + n[0] * 12 * popE + trayVec[0] * flyE,
        baseShift[1] + n[1] * 12 * popE + trayVec[1] * flyE,
        baseShift[2] + n[2] * 12 * popE + trayVec[2] * flyE,
      ];
      const sc = 1.0 - 0.72 * flyE;
      const wm = build3DWaferMesh(spec.pt, spec.normal, spec.radius, curShift, sc);
      state.flyingWafer = {
        tris: wm.tris, rim: wm.rim,
        fillColor: [rgb[0], rgb[1], rgb[2], 0.78 * (1 - flyE * 0.45)],
        rimColor: [0.85, 1.0, 0.94, 0.98 * (1 - flyE * 0.5)],
      };
      scheduleRender();
      if (t < 1) {
        waferAnimRaf = requestAnimationFrame(tick);
      } else {
        waferAnimRaf = 0;
        state.flyingWafer = null;
        addEnFaceBlock(spec, true, true); // skips camera hijack; adds A# + launches floating ✓ celebration!
        if (onDone) onDone();
        scheduleRender();
      }
    };
    waferAnimRaf = requestAnimationFrame(tick);
  }

  function updateShaveTargets(partsOffset, threatenedKeys) {
    const wrap = $('#shave-targets');
    const show = Boolean(
      !state.preBegin &&
      state.phase === 'slice' &&
      !state.parallelSliceId &&
      !state.trayFocusMode &&
      !state.boardSlicesActive &&
      !state.faceViewMode &&
      state.gap === 0 &&
      !state.stowingInFlight
    );
    if (!show) {
      if (wrap.childElementCount) wrap.replaceChildren();
      return;
    }
    const unsampled = getUnsampledEnFaceSpecs();
    const assessBlind = state.sessionMode === 'assessment' && !state.reviewRevealed;
    const rect = stage.getBoundingClientRect();
    const cssW = rect.width || 800, cssH = rect.height || 600;
    const toCssX = state.W ? cssW / state.W : 1, toCssY = state.H ? cssH / state.H : 1;

    // Reconcile DOM nodes cleanly without flickering on every frame
    const existingByKey = new Map(Array.from(wrap.children).map(el => [el.dataset.efKey, el]));
    const keepKeys = new Set(unsampled.map(s => s.key));
    for (const [k, el] of existingByKey) if (!keepKeys.has(k)) el.remove();

    unsampled.forEach(sp => {
      let btn = existingByKey.get(sp.key);
      const isThreat = threatenedKeys.has(sp.key);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shave-node';
        btn.dataset.efKey = sp.key;
        btn.innerHTML = `<span class="shave-ring" aria-hidden="true">✂</span><span class="shave-tag"></span>`;
        btn.onmouseenter = () => { state.hoveredShaveKey = sp.key; scheduleRender(); };
        btn.onmouseleave = () => { if (state.hoveredShaveKey === sp.key) { state.hoveredShaveKey = null; scheduleRender(); } };
        btn.onclick = e => { e.stopPropagation(); shaveEnFaceEnd(sp); };
        wrap.append(btn);
      }
      btn.classList.toggle('threatened', isThreat);
      const tag = btn.querySelector('.shave-tag');
      const name = assessBlind ? 'surgical end' : sp.short;
      tag.textContent = isThreat ? `⚠ Wrong plane — shave ${name} en-face` : `✂ Shave ${name} (en face)`;
      btn.title = tag.textContent;

      const o = partsOffset[sp.partKey] || [0, 0, 0];
      const segSh = getEndShiftOnBoard(sp);
      const [sx, sy] = projectPoint(sp.pt[0] + o[0] + segSh[0], sp.pt[1] + o[1] + segSh[1], sp.pt[2] + o[2] + segSh[2]);
      const cx = Math.max(204, Math.min(cssW - 36, sx * toCssX));
      const cy = Math.max(58, Math.min(cssH - 58, sy * toCssY));
      btn.style.left = cx.toFixed(1) + 'px';
      btn.style.top = cy.toFixed(1) + 'px';
    });
  }

  // Colour-coded Orientation Landmarks (matching 5-colour SOP ink & anatomical colours!)
  function landmarkTheme(hex) {
    const [r, g, b] = hexToRgb01(hex).map(v => Math.round(v * 255));
    const isDark = (r * 0.299 + g * 0.587 + b * 0.114) < 55;
    const borderCol = isDark ? '#94a3b8' : hex;
    return {
      col: borderCol,
      bg: isDark ? 'rgba(15, 23, 42, 0.90)' : `rgba(${r}, ${g}, ${b}, 0.22)`,
      active: isDark ? 'rgba(30, 41, 59, 0.96)' : `rgba(${r}, ${g}, ${b}, 0.44)`,
      glow: isDark ? 'rgba(148, 163, 184, 0.45)' : `rgba(${r}, ${g}, ${b}, 0.45)`,
    };
  }

  function buildLandmarks() {
    const { head, body, classic } = getProcedureFlags();
    const items = [];
    const add = (label, desc, pt, partKey, angle, outNorm, colorHex) => items.push({ label, desc, pt, partKey, angle, outNorm, colorHex });

    if (state.mode !== 3) {
      add('Pancreatic neck', state.mode === 2 ? 'Cut end facing removed head.' : 'Pancreatic neck transection (Green ink · sample en face as A1).', [14, 9, 4], state.mode === 2 ? 'Body' : 'Head', state.mode === 2 ? [1.33, 0.17] : [-1.23, 0.16], state.mode === 2 ? [-1, 0, 0.2] : [1, 0, 0.2], '#16a34a');
    }
    if (head) {
      add('CBD margin', 'Superior cut end of common bile duct (un-inked · sample en face as A2).', [-7, 48, -7], 'CBD', [-0.3, 1.01], [0, 0.85, -0.5], '#84cc16');
      add('SMV groove', 'Smooth concave vascular groove (Blue ink · <1 mm rule · Group C).', [7, 3, -5], 'Head', [-2.43, -0.14], [0.45, 0, -0.88], '#2563eb');
      add('SMA / uncinate', 'Rough dissected uncinate edge facing SMA (Red ink · <1 mm rule · Group B).', [17, -16, -6], 'Head', [-1.95, -0.28], [0.7, -0.35, -0.62], '#dc2626');
      add(classic ? 'Gastric margin' : 'Proximal duod.', classic ? 'Distal gastric cuff (sample en face as A3).' : 'Pylorus-preserving proximal duodenal cut end (A3).', classic ? [29, 45, 1] : [-15, 36, 2], classic ? 'Classical' : 'Duodenum', [-0.93, 0.36], [0.3, 0.85, 0.4], '#d37a6e');
      add('Distal bowel', 'Distal jejunal / duodenal cut end (sample en face as A4).', [23, -33, -6], classic ? 'Classical' : 'Duodenum', [-0.84, -0.47], [0.5, -0.75, -0.4], '#c26d61');
      add('Ampulla', 'Ampulla of Vater at medial duodenal wall (sample G1 / F8).', [-37, -6, -2], classic ? 'Classical' : 'Duodenum', [0.38, 0], [-0.85, 0, 0.5], '#ec4899');
    }
    add('Anterior surface', 'Free peritonealised anterior aspect (Yellow ink · breach required; 1 mm rule N/A · Group E).', head ? [-18, 0, 16] : [53, 11, 12], head ? 'Head' : 'Body', [0, 0], [0, 0, 1], '#eab308');
    add('Posterior margin', 'Smooth fibrous posterior head aspect (Black ink · <1 mm rule · Group D).', head ? [-17, 3, -16] : [53, 9, -10], head ? 'Head' : 'Body', [pi, 0], [0, 0, -1], '#18181b');
    if (body) add('Splenic hilum', 'Spleen included; splenic vessels and hilar nodes omitted in schematic.', [114, 21, -5], 'Spleen', [0.42, 0.14], [0.6, 0.2, 0.75], '#964259');

    state.items = items;
    const listEl = $('#list'), pinsEl = $('#pins');
    listEl.replaceChildren(); pinsEl.replaceChildren();
    items.forEach((it, i) => {
      const th = landmarkTheme(it.colorHex);
      const lb = document.createElement('button');
      lb.type = 'button';
      lb.style.setProperty('--lm-col', th.col);
      lb.style.setProperty('--lm-bg', th.bg);
      lb.style.setProperty('--lm-active', th.active);
      lb.style.setProperty('--lm-glow', th.glow);
      lb.innerHTML = '<i>' + String(i + 1).padStart(2, '0') + '</i>' + it.label;
      lb.setAttribute('aria-pressed', 'false');
      lb.onclick = () => selectLandmark(i, true);
      listEl.append(lb);

      const pb = document.createElement('button');
      pb.type = 'button';
      pb.className = 'pin';
      pb.style.borderColor = th.col;
      pb.textContent = String(i + 1);
      pb.title = it.label;
      pb.setAttribute('aria-label', 'Landmark ' + (i + 1) + ': ' + it.label);
      pb.setAttribute('aria-pressed', 'false');
      pb.onclick = () => selectLandmark(i, true);
      pinsEl.append(pb);
    });
    selectLandmark(0, false);
  }

  function selectLandmark(idx, moveCam) {
    state.selectedPin = idx;
    const it = state.items[idx];
    if (!it) return;
    const th = landmarkTheme(it.colorHex);
    const noteEl = $('#landmarks-panel .note');
    if (noteEl) {
      noteEl.style.setProperty('--lm-col', th.col);
      noteEl.style.setProperty('--lm-bg', th.bg);
      noteEl.style.setProperty('--lm-glow', th.glow);
    }
    $('#title').textContent = String(idx + 1).padStart(2, '0') + ' · ' + it.label;
    streamAffectText($('#desc'), it.desc, { speed: 44 });
    Array.from($('#list').children).forEach((b, j) => b.setAttribute('aria-pressed', String(j === idx)));
    Array.from($('#pins').children).forEach((b, j) => b.setAttribute('aria-pressed', String(j === idx)));
    if (moveCam) {
      if (getActiveSlice()) {
        state.activeSliceId = null;
        state.isolatePiece = null;
      }
      [state.yaw, state.pitch] = it.angle;
      state.camName = '';
      if (state.sessionMode === 'learn') { state.marks = true; $('#marks').checked = true; }
      logEvent('orient_landmark', { landmark: it.label });
    }
    scheduleRender();
  }

  function updatePins(partsOffset) {
    const show = isPinsAllowed() && Math.abs(state.specimenDrop.dropY) < 8;
    const pinsEl = $('#pins'), svgEl = $('#pin-leaders');
    pinsEl.hidden = !show;
    svgEl.style.display = show ? 'block' : 'none';
    if (!show) return;

    const rect = stage.getBoundingClientRect();
    const cssW = rect.width || 1, cssH = rect.height || 1;
    const toCssX = state.W ? cssW / state.W : 1, toCssY = state.H ? cssH / state.H : 1;
    const A = Math.cos(state.yaw), B = Math.sin(state.yaw), C = Math.cos(state.pitch), D = Math.sin(state.pitch);

    const nodes = state.items.map((it, i) => {
      const o = partsOffset[it.partKey] || [0, 0, 0];
      const [sx, sy] = projectPoint(it.pt[0] + o[0], it.pt[1] + o[1], it.pt[2] + o[2]);
      const [nx, ny, nz] = it.outNorm;
      const vnz = ny * D + (nz * A - nx * B) * C;
      return { i, ax: sx * toCssX, ay: sy * toCssY, x: sx * toCssX, y: sy * toCssY, isBack: vnz < -0.15 };
    });

    const minDist = 29;
    const bottomClear = cssW <= 540 ? 86 : 52;
    for (let iter = 0; iter < 14; iter++) {
      for (let a = 0; a < nodes.length; a++) {
        for (let b = a + 1; b < nodes.length; b++) {
          let dx = nodes[b].x - nodes[a].x, dy = nodes[b].y - nodes[a].y, d = Math.hypot(dx, dy);
          if (d < minDist) {
            if (d < 0.01) { dx = 1; dy = (a % 2 ? 1 : -1) * 0.7; d = Math.hypot(dx, dy); }
            const push = (minDist - d) * 0.52, ux = dx / d, uy = dy / d;
            const wa = nodes[a].isBack && !nodes[b].isBack ? 0.75 : (!nodes[a].isBack && nodes[b].isBack ? 0.25 : 0.5);
            nodes[a].x -= ux * push * wa; nodes[a].y -= uy * push * wa;
            nodes[b].x += ux * push * (1 - wa); nodes[b].y += uy * push * (1 - wa);
          }
        }
      }
      for (const nd of nodes) {
        nd.x = Math.max(16, Math.min(cssW - 16, nd.x));
        nd.y = Math.max(52, Math.min(cssH - bottomClear, nd.y));
      }
    }

    let svg = '';
    nodes.forEach(nd => {
      const btn = pinsEl.children[nd.i];
      if (!btn) return;
      btn.style.left = nd.x + 'px'; btn.style.top = nd.y + 'px';
      btn.classList.toggle('back', nd.isBack);
      btn.style.zIndex = nd.i === state.selectedPin ? '5' : (nd.isBack ? '1' : '3');
      if (Math.hypot(nd.x - nd.ax, nd.y - nd.ay) > 6 && nd.ax > 0 && nd.ax < cssW && nd.ay > 0 && nd.ay < cssH) {
        svg += `<line x1="${nd.ax.toFixed(1)}" y1="${nd.ay.toFixed(1)}" x2="${nd.x.toFixed(1)}" y2="${nd.y.toFixed(1)}" stroke="${nd.isBack ? '#ffffff55' : '#a8f0d8aa'}" stroke-width="1.2" ${nd.isBack ? 'stroke-dasharray="3,2"' : ''}/>`
          + `<circle cx="${nd.ax.toFixed(1)}" cy="${nd.ay.toFixed(1)}" r="2.3" fill="${nd.isBack ? '#ffffff77' : '#a8f0d8'}"/>`;
      }
    });
    svgEl.innerHTML = svg;
  }

  // Knife contour helper
  function computePlaneRingLines(axis, cutVal) {
    const drawList = getActiveDrawList().filter(k => k !== 'Lesion' && k !== 'Duct' && k !== 'TailDuct');
    const partsOffset = getPartsOffset();
    const out = [];
    for (const key of drawList) {
      const segs = sliceMeshWithPlane(meshes[key], axis, cutVal, 1, partsOffset[key]);
      for (let i = 0; i < segs.length; i += 4) {
        if (axis === 'axial') out.push(segs[i], cutVal, segs[i + 1], segs[i + 2], cutVal, segs[i + 3]);
        else out.push(cutVal, segs[i + 1], segs[i], cutVal, segs[i + 3], segs[i + 2]);
      }
    }
    return out.length ? new Float32Array(out) : null;
  }

  function updateKnifeContour() {
    if (state.phase !== 'slice' || state.gap > 0 || state.trayFocusMode || state.parallelSliceId || state.heldSliceId || state.boardSlicesActive) {
      state.knifeContourLines = null;
      return;
    }
    state.knifeContourLines = computePlaneRingLines(state.sliceAxis, state.slicePos);
  }

  function getKnifeBounds() {
    const { head, body } = getProcedureFlags();
    return state.sliceAxis === 'axial'
      ? { xMin: head ? -64 : 10, xMax: body ? 132 : 36, zMin: -28, zMax: 28 }
      : { yMin: -46, yMax: 66, zMin: -28, zMax: 28 };
  }

  // Convert unified state.boardSegs into WebGL2 render pieces (with strict per-piece caps & whole-side Face A/B zoom-fade!)
  function buildLiveBoardPieces() {
    if (!state.boardSegs.length) return null;
    const refAxis = state.boardSegs[0].axis;
    const { faceFadeA, faceFadeB } = computeFaceFadeAlphas(refAxis);
    // Determine reference plane separating Side A (above) from Side B (below) for Face A / Face B fade!
    const refCoord = state.faceRefCoord !== null ? state.faceRefCoord : state.lastCutCoord;

    return state.boardSegs.map(seg => {
      const ax = seg.axis === 'axial' ? 0 : 1;
      const isFiniteLo = Number.isFinite(seg.lo);
      const isFiniteHi = Number.isFinite(seg.hi);
      let clipMode = 0, clipVal = 0, slabOnly = 0, slabRange = [0, 0];
      if (isFiniteLo && isFiniteHi) {
        slabOnly = 1; slabRange = [seg.lo, seg.hi];
      } else if (isFiniteLo) {
        clipMode = 1; clipVal = seg.lo;
      } else if (isFiniteHi) {
        clipMode = -1; clipVal = seg.hi;
      }

      // Compute whole-side opacity fade:
      // Facing Face B & zooming in -> EVERY piece on Side A (seg.lo >= refCoord) fades 1.0 -> 0.0!
      // Facing Face A & zooming in -> EVERY piece on Side B (seg.hi <= refCoord) fades 1.0 -> 0.0!
      let pieceAlpha = 1.0;
      if (refCoord !== null) {
        if (isFiniteLo && seg.lo >= refCoord - 0.15) pieceAlpha = faceFadeA;
        else if (isFiniteHi && seg.hi <= refCoord + 0.15) pieceAlpha = faceFadeB;
      }

      const caps = [];
      if (seg.hiCap && seg.hiCap.data) {
        caps.push({ sliceId: seg.hiCap.sliceId, data: seg.hiCap.data, coord: seg.hiCap.coord + 0.06, shade: 1.0 });
      }
      if (seg.loCap && seg.loCap.data) {
        caps.push({ sliceId: seg.loCap.sliceId, data: seg.loCap.data, coord: seg.loCap.coord - 0.06, shade: 0.95 });
      }

      return {
        id: seg.uid,
        pickId: seg.pickId,
        clipMode, clipAxis: ax, clipVal,
        slabOnly, slabRange,
        shift: seg.shift,
        scale: seg.scale,
        pivot: seg.pivot,
        alpha: pieceAlpha,
        highlight: state.hoveredPickId === seg.pickId && state.phase === 'slice' && !state.parallelSliceId && !state.trayFocusMode,
        isSlice: seg.kind === 'slice',
        caps,
      };
    });
  }

  // Compute per-piece 2D CSS screen bounding boxes so #cut-plane-pop NEVER overlaps ANY piece of the specimen!
  function computeSpecimenScreenBBox(partsOffset, renderPieces) {
    const rect = stage.getBoundingClientRect();
    const cssW = rect.width || 800, cssH = rect.height || 600;
    const toCssX = state.W ? cssW / state.W : 1, toCssY = state.H ? cssH / state.H : 1;
    const drawList = getActiveDrawList().filter(k => k !== 'Lesion' && k !== 'Duct' && k !== 'TailDuct');
    const rLes = getLesionScale();
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    const pieceBoxes = [];
    const pcs = renderPieces && renderPieces.length ? renderPieces : [{ shift: [0, 0, 0], scale: 1, pivot: [0, 0, 0], alpha: 1 }];
    for (const pc of pcs) {
      if (pc.alpha !== undefined && pc.alpha <= 0.05) continue;
      let pMinX = 1e9, pMaxX = -1e9, pMinY = 1e9, pMaxY = -1e9;
      const sh = pc.shift || [0, 0, 0], sc = pc.scale !== undefined ? pc.scale : 1, pv = pc.pivot || [0, 0, 0];
      for (const key of drawList) {
        const m = meshes[key], o = partsOffset[key], r = key === 'Lesion' ? rLes : 1;
        const xs = [m.min[0] * r + o[0], m.max[0] * r + o[0]];
        const ys = [m.min[1] * r + o[1], m.max[1] * r + o[1]];
        const zs = [m.min[2] * r + o[2], m.max[2] * r + o[2]];
        if (pc.slabOnly) {
          if (pc.clipAxis === 0) { ys[0] = Math.max(ys[0], pc.slabRange[0]); ys[1] = Math.min(ys[1], pc.slabRange[1]); }
          else { xs[0] = Math.max(xs[0], pc.slabRange[0]); xs[1] = Math.min(xs[1], pc.slabRange[1]); }
        } else if (pc.clipMode === 1) {
          if (pc.clipAxis === 0) ys[0] = Math.max(ys[0], pc.clipVal); else xs[0] = Math.max(xs[0], pc.clipVal);
        } else if (pc.clipMode === -1) {
          if (pc.clipAxis === 0) ys[1] = Math.min(ys[1], pc.clipVal); else xs[1] = Math.min(xs[1], pc.clipVal);
        }
        if (xs[0] > xs[1] || ys[0] > ys[1]) continue;
        for (const x of xs) for (const y of ys) for (const z of zs) {
          const wx = pv[0] + (x - pv[0]) * sc + sh[0];
          const wy = pv[1] + (y - pv[1]) * sc + sh[1];
          const wz = pv[2] + (z - pv[2]) * sc + sh[2];
          const [sx, sy] = projectPoint(wx, wy, wz);
          const cx = sx * toCssX, cy = sy * toCssY;
          if (cx < pMinX) pMinX = cx; if (cx > pMaxX) pMaxX = cx;
          if (cy < pMinY) pMinY = cy; if (cy > pMaxY) pMaxY = cy;
        }
      }
      if (pMinX <= pMaxX) {
        pieceBoxes.push({ id: pc.id, minX: pMinX, maxX: pMaxX, minY: pMinY, maxY: pMaxY });
        if (pMinX < minX) minX = pMinX; if (pMaxX > maxX) maxX = pMaxX;
        if (pMinY < minY) minY = pMinY; if (pMaxY > maxY) maxY = pMaxY;
      }
    }
    if (minX > maxX) return { minX: cssW * 0.35, maxX: cssW * 0.65, minY: cssH * 0.25, maxY: cssH * 0.75, cssW, cssH, pieceBoxes };
    return { minX, maxX, minY, maxY, cssW, cssH, pieceBoxes };
  }

  // Main Render Loop
  function renderFrame() {
    drawPending = false;
    const partsOffset = getPartsOffset();
    computeBaseFit(partsOffset);
    const zoomScale = state.baseScale * state.zoom;

    const cssPxPerMm = zoomScale / state.dpr;
    const targetMm = [5, 10, 20, 25, 50].reduce((b, v) => Math.abs(v * cssPxPerMm - 60) < Math.abs(b * cssPxPerMm - 60) ? v : b, 20);
    $('#scale-line').style.width = Math.max(22, Math.round(targetMm * cssPxPerMm)) + 'px';
    $('#scale-txt').textContent = targetMm + ' mm';
    $('#pct').textContent = Math.round(state.zoom * 100) + '%';
    $('#zoom-out').disabled = state.zoom <= 0.51;
    $('#zoom-in').disabled = state.zoom >= 2.49;

    const activeSlice = getActiveSlice();
    const parallelSlice = state.parallelSliceId ? (state.slices.find(s => s.id === state.parallelSliceId) || null) : null;
    const inReconPiP = state.trayFocusMode;

    // Live knife preview: ONLY visible when the PM40 knife is picked up (`state.knifeHeld`)!
    // Works BOTH on main board (amber warning if crossing un-shaved en-face end) AND inside Slice View (thin-slice knife!)
    let knifePreview = null;
    const knifeActiveOnBoard = !state.preBegin && !inReconPiP && !parallelSlice && !state.heldSliceId && !state.stowingInFlight && !state.boardSlicesActive && state.phase === 'slice' && state.gap === 0 && state.knifeHeld;
    const threatenedSpecs = knifeActiveOnBoard
      ? getThreatenedEnFaceSpecs(state.sliceAxis, state.slicePos)
      : [];
    const threatenedKeys = new Set(threatenedSpecs.map(s => s.key));

    if (!state.preBegin && !inReconPiP && !state.thinAnimInFlight && parallelSlice && state.phase === 'slice' && state.knifeHeld && state.parThinPos !== null && (parallelSlice.hi - parallelSlice.lo) >= 2.0) {
      const cShift = parallelSlice.axis === 'axial'
        ? [0, state.centre[1] - parallelSlice.cutVal, 0]
        : [state.centre[0] - parallelSlice.cutVal, 0, 0];
      knifePreview = {
        visible: true, axis: parallelSlice.axis, cutVal: state.parThinPos,
        bounds: getKnifeBounds(), contourLines: null, shift: cShift, warn: false,
      };
    } else if (knifeActiveOnBoard) {
      let knifeShift = [0, 0, 0];
      const hostSeg = state.boardSegs.find(s => s.axis === state.sliceAxis && state.slicePos > s.lo && state.slicePos < s.hi);
      if (hostSeg) knifeShift = hostSeg.shift;
      knifePreview = { visible: true, axis: state.sliceAxis, cutVal: state.slicePos, bounds: getKnifeBounds(), contourLines: state.knifeContourLines, shift: knifeShift, warn: threatenedKeys.size > 0 };
    }

    // Build 3D dashed shave rings around unsampled surgical ends in 02 Slice & Block!
    let shaveRings = null;
    if (!state.preBegin && !inReconPiP && !parallelSlice && !state.boardSlicesActive && !state.faceViewMode && state.phase === 'slice' && state.gap === 0) {
      const unsampled = getUnsampledEnFaceSpecs();
      if (unsampled.length) {
        shaveRings = unsampled.map(sp => {
          const isTh = threatenedKeys.has(sp.key);
          const isHov = state.hoveredShaveKey === sp.key;
          const o = partsOffset[sp.partKey] || [0, 0, 0];
          const segSh = getEndShiftOnBoard(sp);
          const sh = [o[0] + segSh[0], o[1] + segSh[1], o[2] + segSh[2]];
          return {
            verts: build3DShaveRingVerts(sp.pt, sp.normal, sp.radius, sh),
            color: isTh ? [1.0, 0.76, 0.16, 0.98] : isHov ? [0.64, 1.0, 0.88, 0.98] : [0.32, 0.90, 0.80, 0.74],
          };
        });
      }
    }

    const activeDraft = (!state.preBegin && !inReconPiP && state.phase === 'block' && parallelSlice && state.blockPlacing) ? state.draft : null;

    // Highlight slab in Reconstructed Top-Right PiP window!
    let highlightSlabRange = null;
    if (inReconPiP && state.slices.length) {
      const targetId = state.pipHoveredSliceId || state.traySelectedSliceId || state.activeSliceId;
      const hiSl = state.slices.find(s => s.id === targetId) || state.slices[0];
      if (hiSl) {
        highlightSlabRange = { axis: hiSl.axis, lo: hiSl.lo, hi: hiSl.hi };
        $('#pip-caption').textContent = `Cut plane · ${hiSl.id} (${hiSl.axis === 'axial' ? 'Y' : 'X'} = ${hiSl.cutVal >= 0 ? '+' : ''}${hiSl.cutVal.toFixed(1)} mm)`;
      }
    }

    const activeDraw = getActiveDrawList();
    // Unified board pieces: either "Move slices to board" reconstructed animation OR live state.boardSegs!
    const livePieces = (!inReconPiP && !parallelSlice)
      ? (state.boardPieces || buildLiveBoardPieces())
      : null;
    state.lastBoardPieces = livePieces;

    // Physical 3D PM40 Knife + Magnetic Bench Cradle (02 Slice & Block)
    const knife3D = buildKnife3DState(inReconPiP, parallelSlice, threatenedKeys.size > 0);
    state.lastKnife3D = knife3D;

    // Physical 3D Tissue-Dye Ink Bottles on the cutting board (01 Ink)
    const bottles3D = buildBottles3DState(inReconPiP);
    state.lastBottles3D = bottles3D;

    renderer.drawScene({
      W: state.W, H: state.H,
      yaw: state.yaw, pitch: state.pitch,
      centre: state.centre, zoomScale, pan: state.pan,
      drawList: activeDraw, partsOffset, lesionScale: getLesionScale(),
      overlayOn: inReconPiP ? true : isOverlayAllowed(),
      inkHexMap: state.inkHexMap,
      highlightRegion: state.phase === 'ink' ? state.highlightRegion : 0,
      showRegions: state.phase === 'ink',
      activeSlice: null,
      singleCut: null,
      parallelSlice: inReconPiP ? null : parallelSlice,
      parallelPieces: inReconPiP ? null : state.parallelPieces,
      splitGapMm: state.splitGapMm,
      isolatePiece: null,
      removedSlabs: [],
      flyingSlab: null,
      boardPieces: livePieces,
      highlightSlabRange,
      reconstructedMode: inReconPiP,
      knifePreview,
      knife3D,
      bottles3D,
      specimenTransform: state.specimenDrop,
      shaveRings,
      flyingWafer: inReconPiP ? null : state.flyingWafer,
      committedSliceRings: null,
      explodeGuides: (inReconPiP || parallelSlice || livePieces) ? null : buildExplodeGuides(partsOffset, activeDraw),
      blocks: inReconPiP ? [] : state.blocks,
      activeBlockDraft: activeDraft,
      selectedBlockId: state.selectedBlockId,
    });

    state.specimenBBoxCss = computeSpecimenScreenBBox(partsOffset, livePieces);
    updateCutPlanePopup();
    updateShaveTargets(partsOffset, threatenedKeys);
    updateKnife3DTag(knife3D);
    updateBottleTags(bottles3D);
    // Show big bold "← Return to 3D View" button whenever in Face A or Face B view on the board!
    const showReturn3D = Boolean(state.faceViewMode && !parallelSlice && !inReconPiP && state.phase === 'slice');
    $('#btn-return-3d').classList.toggle('hidden', !showReturn3D);

    updatePins(partsOffset);
    for (const b of $('#cam-nav').children) b.setAttribute('aria-pressed', String(b.textContent === state.camName));

    // Legend
    const { head } = getProcedureFlags();
    const rows = [];
    if (isOverlayAllowed()) {
      rows.push('<div class="leg-row"><span class="swatch sw-tumour"></span>Tumour</div>');
      rows.push('<div class="leg-row"><span class="swatch sw-duct"></span>Main pancreatic duct</div>');
    }
    if (head) rows.push('<div class="leg-row"><span class="swatch sw-cbd"></span>Common bile duct</div>');
    const inkedCount = Object.keys(state.inkHexMap).length;
    if (inkedCount) rows.push(`<div class="leg-row" style="border-top:1px solid #ffffff22;padding-top:2px;margin-top:2px">Inked margins: ${inkedCount}/5</div>`);
    $('#legend').innerHTML = rows.join('');
    $('#legend').style.display = rows.length ? '' : 'none';
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.W = Math.max(1, Math.round(rect.width * state.dpr));
    state.H = Math.max(1, Math.round(rect.height * state.dpr));
    canvas.width = state.W; canvas.height = state.H;
    scheduleRender();
  }

  function setView(name, instant) {
    state.camName = name;
    state.faceViewMode = null;
    state.faceRefCoord = null;
    const [ty, tp] = VIEWS[name];
    state.pan = [0, 0];
    if (instant) { state.yaw = ty; state.pitch = tp; state.zoom = 1.0; scheduleRender(); }
    else animateCameraTo(ty, tp, 460, 1.0);
  }

  // ============================================================
  // Physical 3D PM40 Knife + 3D Tissue-Dye Ink Bottles + Tumour-Proximity G091 Rules
  // ============================================================
  function makeRotMatXYZ(rx, ry, rz) {
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    return new Float32Array([
      cy * cz, cy * sz, -sy,
      sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy,
      cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy,
    ]);
  }

  // Staggered springy plop-in animation for the 5 3D Ink Bottles whenever entering 01 Ink!
  let bottlePlopRaf = 0;
  function triggerBottlesPlop() {
    if (bottlePlopRaf) cancelAnimationFrame(bottlePlopRaf);
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      state.bottleDrop = [0, 0, 0, 0, 0];
      state.bottleScale = [1, 1, 1, 1, 1];
      scheduleRender();
      return;
    }
    const stagger = 55;
    const dropDur = 210;
    const bounceDur = 360;
    const total = stagger * 4 + dropDur + bounceDur;
    const t0 = performance.now();
    state.bottleDrop = [44, 44, 44, 44, 44];
    state.bottleScale = [0.92, 0.92, 0.92, 0.92, 0.92];
    scheduleRender();
    const tick = now => {
      const el = now - t0;
      for (let i = 0; i < 5; i++) {
        const local = el - i * stagger;
        if (local <= 0) {
          state.bottleDrop[i] = 44;
          state.bottleScale[i] = 0.92;
        } else if (local < dropDur) {
          const u = local / dropDur;
          state.bottleDrop[i] = 44 * (1 - u * u * u);
          state.bottleScale[i] = 0.92 + 0.08 * u;
        } else if (local < dropDur + bounceDur) {
          const v = (local - dropDur) / bounceDur;
          const damp = Math.exp(-v * 5.6);
          const osc = Math.sin(v * Math.PI * 2.8);
          state.bottleDrop[i] = Math.max(0, -osc) * 4.5 * damp;
          state.bottleScale[i] = 1.0 + 0.11 * damp * osc;
        } else {
          state.bottleDrop[i] = 0;
          state.bottleScale[i] = 1;
        }
      }
      scheduleRender();
      if (el < total) bottlePlopRaf = requestAnimationFrame(tick);
      else {
        bottlePlopRaf = 0;
        state.bottleDrop = [0, 0, 0, 0, 0];
        state.bottleScale = [1, 1, 1, 1, 1];
        scheduleRender();
      }
    };
    bottlePlopRaf = requestAnimationFrame(tick);
  }

  function projectFixedPoint(vx, vy, fixedScale) {
    return [state.W * 0.5 + vx * fixedScale, state.H * 0.5 - vy * fixedScale];
  }

  function buildKnife3DState(inReconPiP, parallelSlice, warn) {
    const visible = !state.preBegin && !inReconPiP && state.phase === 'slice' && state.gap === 0;
    if (!visible) return null;

    const bounds = getKnifeBounds();
    const isPar = Boolean(parallelSlice);
    const fixedScale = Math.min(state.W, state.H) / 160;
    const halfW_u = (state.W * 0.5) / fixedScale;
    const halfH_u = (state.H * 0.5) / fixedScale;

    // Magnetic bench cradle & resting 3D PM40 knife stay in FIXED 3D bench space at bottom-right (NEVER rotate with specimen!)
    const restPos = [halfW_u - 42, -halfH_u + 24, 0];
    const restRot = makeRotMatXYZ(0.32, -0.34, -0.10);
    const restScale = 0.36;

    if (!state.knifeHeld) {
      const hoverLift = state.knifeHoverId === 250 ? 2.6 : 0;
      const pos = [restPos[0], restPos[1] + hoverLift, restPos[2]];
      return {
        visible: true, held: false, showCradle: true,
        restFixed: true, knifeFixed: true, fixedScale,
        restPos, restRot, restScale,
        pos, rot: restRot, scale: restScale,
        hoverKnife: state.knifeHoverId === 250,
        hoverCradle: false, warn: false, stroking: false,
      };
    }

    const ax = isPar ? parallelSlice.axis : state.sliceAxis;
    const coord = isPar ? (state.parThinPos !== null ? state.parThinPos : parallelSlice.cutVal) : state.slicePos;
    let hostShift = [0, 0, 0];
    if (isPar) {
      hostShift = ax === 'axial'
        ? [0, state.centre[1] - parallelSlice.cutVal, 0]
        : [state.centre[0] - parallelSlice.cutVal, 0, 0];
    } else {
      const hostSeg = state.boardSegs.find(s => s.axis === ax && coord > s.lo && coord < s.hi);
      if (hostSeg) hostShift = hostSeg.shift;
    }

    const sp = state.knifeStrokeProg || 0;
    const zStart = bounds.zMax + 15;
    const zEnd = bounds.zMin - 8;
    const zCur = zStart + (zEnd - zStart) * sp;
    const roll = isPar ? (ax === 'axial' ? 0 : pi / 2) : state.knifeRoll;
    const rot = makeRotMatXYZ(0, -0.14, roll);
    const lat = Math.max(-20, Math.min(20, state.knifeLateralMm || 0));

    let pos;
    if (ax === 'axial') {
      pos = [state.centre[0] + hostShift[0] + 10 + lat * 0.45, coord + hostShift[1], zCur + hostShift[2]];
    } else {
      pos = [coord + hostShift[0], state.centre[1] + hostShift[1] + lat * 0.45, zCur + hostShift[2]];
    }

    return {
      visible: true, held: true, showCradle: true,
      restFixed: true, knifeFixed: false, fixedScale,
      restPos, restRot, restScale,
      pos, rot, scale: isPar ? 0.48 : 0.56,
      hoverKnife: false,
      hoverCradle: state.knifeHoverId === 251,
      warn: Boolean(warn),
      stroking: state.knifeStroking,
    };
  }

  function updateKnife3DTag(knife3D) {
    const tag = $('#knife-3d-tag');
    if (!tag) return;
    if (!knife3D || !knife3D.visible || state.trayFocusMode) {
      tag.classList.add('hidden');
      return;
    }
    const rect = stage.getBoundingClientRect();
    const toCssX = state.W ? (rect.width || 800) / state.W : 1;
    const toCssY = state.H ? (rect.height || 600) / state.H : 1;
    const [sx, sy] = knife3D.restFixed
      ? projectFixedPoint(knife3D.restPos[0] + 6, knife3D.restPos[1] - 9, knife3D.fixedScale)
      : projectPoint(knife3D.restPos[0] + 8, knife3D.restPos[1] - 9, knife3D.restPos[2]);
    const px = Math.max(92, Math.min((rect.width || 800) - 96, sx * toCssX));
    const py = Math.max(70, Math.min((rect.height || 600) - 52, sy * toCssY));
    tag.style.left = Math.round(px) + 'px';
    tag.style.top = Math.round(py) + 'px';
    tag.classList.toggle('setdown', knife3D.held);
    tag.textContent = knife3D.held ? 'Set PM40 knife down' : 'PM40 Knife · Click to pick up';
    tag.classList.remove('hidden');
  }

  function buildBottles3DState(inReconPiP) {
    const { head } = getProcedureFlags();
    const visible = !state.preBegin && !inReconPiP && state.phase === 'ink' && head;
    if (!visible) return null;
    const fixedScale = Math.min(state.W, state.H) / 160;
    const halfW_u = (state.W * 0.5) / fixedScale;
    const halfH_u = (state.H * 0.5) / fixedScale;
    const scale = 0.68;
    // Anchored in FIXED 3D bench space at bottom-left/center (NEVER rotates when rotating the specimen!)
    const trayPos = [-Math.min(26, halfW_u * 0.20), -halfH_u + 24, 0];
    const tiltRot = makeRotMatXYZ(0.24, 0.0, 0.0);
    const spacing = 22.8 * scale;
    const shortTag = { 1: 'Post', 2: 'SMV', 3: 'SMA', 4: 'Neck', 5: 'Ant' };
    const items = SURFACE_REGIONS.map((r, i) => {
      const xOff = (i - 2) * spacing;
      const rawRgb = hexToRgb01(state.sopColors[r.id].hex);
      const rgb = [Math.max(0.14, rawRgb[0]), Math.max(0.16, rawRgb[1]), Math.max(0.20, rawRgb[2])];
      return {
        regionId: r.id,
        short: shortTag[r.id] || r.short,
        hex: state.sopColors[r.id].hex,
        rgb,
        pos: [trayPos[0] + xOff, trayPos[1], trayPos[2]],
        dropY: state.bottleDrop[i] || 0,
        scaleMul: state.bottleScale[i] || 1,
        active: state.activeBrushRegion === r.id,
        hovered: state.knifeHoverId === (240 + r.id),
        done: Boolean(state.inkHexMap[r.id] && state.inkHexMap[r.id].toLowerCase() === state.sopColors[r.id].hex.toLowerCase()),
      };
    });
    return { visible: true, fixed: true, fixedScale, rot: tiltRot, trayRot: tiltRot, trayPos, scale, items };
  }

  function updateBottleTags(bottles3D) {
    const wrap = $('#bottle-tags');
    const bar = $('#ink-board-bar');
    const showBar = Boolean(!state.preBegin && state.phase === 'ink' && !state.trayFocusMode);
    if (bar) bar.classList.toggle('hidden', !showBar);
    if (!wrap) return;
    if (!bottles3D || !bottles3D.visible || state.trayFocusMode) {
      if (wrap.childElementCount) wrap.replaceChildren();
      return;
    }
    const rect = stage.getBoundingClientRect();
    const cssW = rect.width || 800, cssH = rect.height || 600;
    const toCssX = state.W ? cssW / state.W : 1, toCssY = state.H ? cssH / state.H : 1;
    const existing = new Map(Array.from(wrap.children).map(el => [Number(el.dataset.rid), el]));
    bottles3D.items.forEach(b => {
      let el = existing.get(b.regionId);
      if (!el) {
        el = document.createElement('div');
        el.className = 'btag';
        el.dataset.rid = String(b.regionId);
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.innerHTML = `<span class="btag-dot"></span><span class="btag-lbl"></span><span class="btag-done"></span><label class="btag-edit" title="Customise SOP colour">✎<input type="color" aria-label="Customise ${b.short} ink colour"></label>`;
        el.onclick = e => {
          if (e.target.closest('.btag-edit')) return;
          state.activeBrushRegion = b.regionId;
          state.highlightRegion = b.regionId;
          syncInkUI();
          scheduleRender();
        };
        el.onmouseenter = () => { state.knifeHoverId = 240 + b.regionId; state.highlightRegion = b.regionId; scheduleRender(); };
        el.onmouseleave = () => { state.knifeHoverId = 0; state.highlightRegion = 0; scheduleRender(); };
        const picker = el.querySelector('input[type=color]');
        picker.oninput = e => {
          e.stopPropagation();
          const newHex = picker.value;
          const prevHex = state.sopColors[b.regionId].hex;
          state.sopColors[b.regionId] = { hex: newHex, name: `Custom (${newHex})` };
          if (state.inkHexMap[b.regionId] && state.inkHexMap[b.regionId].toLowerCase() === prevHex.toLowerCase()) {
            state.inkHexMap[b.regionId] = newHex;
            refreshAllSliceTextures();
          }
          syncInkUI(); renderChecklist(); scheduleRender();
        };
        wrap.append(el);
      }
      const [sx, sy] = projectFixedPoint(b.pos[0], b.pos[1] - 5.2, bottles3D.fixedScale);
      const px = Math.max(40, Math.min(cssW - 40, sx * toCssX));
      const py = Math.max(66, Math.min(cssH - 54, sy * toCssY));
      el.style.left = Math.round(px) + 'px';
      el.style.top = Math.round(py) + 'px';
      el.classList.toggle('active', b.active);
      el.querySelector('.btag-dot').style.background = b.hex;
      el.querySelector('.btag-lbl').textContent = b.short;
      el.querySelector('.btag-done').textContent = b.done ? '✓' : '';
      const picker = el.querySelector('input[type=color]');
      if (picker && picker.value.toLowerCase() !== b.hex.toLowerCase()) picker.value = b.hex;
    });
  }

  // True 3D Tumour-to-Structure Reach Check for RCPath G091 (F7-F10 apply ONLY where tumour approaches/involves structure!)
  const reachCache = new Map();
  function getTumourStructureReach() {
    const key = `${state.mode}|${state.siteKey}|${state.tumourSizeMm}`;
    if (reachCache.has(key)) return reachCache.get(key);
    const { head, classic, body } = getProcedureFlags();
    const les = meshes.Lesion;
    const sp = SITES[state.siteKey] || [-17, 4, 2];
    const sc = getLesionScale();
    if (!les) return { duod: head, amp: head, cbd: head, mpd: true };

    const lesPts = [];
    const lStep = Math.max(3, Math.floor(les.pos.length / 3 / 90) * 3);
    for (let i = 0; i < les.pos.length; i += lStep) {
      lesPts.push([les.pos[i] * sc + sp[0], les.pos[i + 1] * sc + sp[1], les.pos[i + 2] * sc + sp[2]]);
    }
    const minDistToPoint = (pt) => {
      let best = Infinity;
      for (const lp of lesPts) {
        const d = Math.hypot(lp[0] - pt[0], lp[1] - pt[1], lp[2] - pt[2]);
        if (d < best) best = d;
      }
      return best;
    };
    const minDistToMesh = (meshKey) => {
      const m = meshes[meshKey];
      if (!m) return Infinity;
      let best = Infinity;
      const mStep = Math.max(3, Math.floor(m.pos.length / 3 / 180) * 3);
      for (let j = 0; j < m.pos.length; j += mStep) {
        const mx = m.pos[j], my = m.pos[j + 1], mz = m.pos[j + 2];
        for (const lp of lesPts) {
          const d = Math.hypot(lp[0] - mx, lp[1] - my, lp[2] - mz);
          if (d < best) best = d;
        }
      }
      return best;
    };

    const THRESH_MM = 5.5; // Surface-to-surface <= 5.5 mm = tumour abuts/approaches structure closely (interface block required under G091)
    const bowelKey = classic ? 'Classical' : 'PPPD';
    const dDuod = head ? minDistToMesh(bowelKey) : Infinity;
    const dAmp = head ? minDistToPoint([-35, -6, -2]) : Infinity;
    const dCbd = head ? minDistToMesh('CBD') : Infinity;
    const dMpdHead = head ? minDistToMesh('Duct') : Infinity;
    const dMpdBody = body ? minDistToMesh('TailDuct') : Infinity;

    const res = {
      duod: head && dDuod <= THRESH_MM,
      amp: head && dAmp <= THRESH_MM,
      cbd: head && dCbd <= THRESH_MM,
      mpd: Math.min(dMpdHead, dMpdBody) <= THRESH_MM,
      dists: { duod: Math.round(dDuod), amp: Math.round(dAmp), cbd: Math.round(dCbd), mpd: Math.round(Math.min(dMpdHead, dMpdBody)) },
    };
    reachCache.set(key, res);
    return res;
  }

  function updateKnifeFromPointer(cssX, cssY) {
    const rect = canvas.getBoundingClientRect();
    const px = cssX * (state.W / rect.width), py = cssY * (state.H / rect.height);
    const sc = state.baseScale * state.zoom;
    const vx = (px - state.W * 0.5 - state.pan[0]) / sc;
    const vy = (state.H * 0.5 - py - state.pan[1]) / sc;
    const A = Math.cos(state.yaw), B = Math.sin(state.yaw), C = Math.cos(state.pitch), D = Math.sin(state.pitch);

    const parSl = state.parallelSliceId ? state.slices.find(s => s.id === state.parallelSliceId) : null;
    if (parSl) {
      const thick = parSl.hi - parSl.lo;
      if (thick < 2.0) return;
      const loLim = Math.round((parSl.lo + 0.5) * 2) / 2;
      const hiLim = Math.round((parSl.hi - 0.5) * 2) / 2;
      const frac = Math.max(0, Math.min(1, 1 - (cssY - rect.height * 0.22) / (rect.height * 0.56)));
      const nextVal = Math.round((loLim + frac * (hiLim - loLim)) * 2) / 2;
      state.knifeLateralMm = vx * 0.6;
      if (nextVal !== state.parThinPos) {
        state.parThinPos = nextVal;
        const topMm = Math.max(0, parSl.hi - nextVal).toFixed(1);
        const botMm = Math.max(0, nextVal - parSl.lo).toFixed(1);
        $('#slice-pos-out').value = `${topMm} + ${botMm} mm`;
      }
      scheduleRender();
      return;
    }

    const dx = A * vx + B * D * vy;
    const dy = C * vy;
    let nextPos;
    if (state.sliceAxis === 'axial') {
      const worldY = Math.abs(C) > 0.22 ? (state.centre[1] + dy) : (state.centre[1] + vy);
      let localY = worldY;
      for (const seg of state.boardSegs) {
        if (seg.axis === 'axial') {
          const cand = worldY - seg.shift[1];
          if (cand >= seg.lo && cand <= seg.hi) { localY = cand; break; }
        }
      }
      nextPos = Math.round(Math.max(state.sliceMin, Math.min(state.sliceMax, localY)) * 2) / 2;
      state.knifeLateralMm = dx;
    } else {
      const worldX = Math.abs(A) > 0.22 ? (state.centre[0] + dx) : (state.centre[0] + vx);
      let localX = worldX;
      for (const seg of state.boardSegs) {
        if (seg.axis === 'sagittal') {
          const cand = worldX - seg.shift[0];
          if (cand >= seg.lo && cand <= seg.hi) { localX = cand; break; }
        }
      }
      nextPos = Math.round(Math.max(state.sliceMin, Math.min(state.sliceMax, localX)) * 2) / 2;
      state.knifeLateralMm = dy;
    }

    if (nextPos !== state.slicePos) {
      state.slicePos = nextPos;
      $('#slice-pos-out').value = `${state.sliceAxis === 'axial' ? 'Y' : 'X'} = ${state.slicePos >= 0 ? '+' : ''}${state.slicePos.toFixed(1)} mm`;
      updateKnifeContour();
    }
    scheduleRender();
  }

  let strokeRaf = 0;
  function playKnifeStrokeAndCommit(commitFn) {
    if (state.knifeStroking) return;
    if (strokeRaf) cancelAnimationFrame(strokeRaf);
    state.knifeStroking = true;
    const dur = 250;
    const t0 = performance.now();
    let committed = false;
    const tick = now => {
      const t = Math.min(1, (now - t0) / dur);
      if (t < 0.55) {
        const u = t / 0.55;
        state.knifeStrokeProg = 1 - Math.pow(1 - u, 2.2);
      } else {
        if (!committed) { committed = true; if (commitFn) commitFn(); }
        const u = (t - 0.55) / 0.45;
        state.knifeStrokeProg = 1 - u * u;
      }
      scheduleRender();
      if (t < 1) {
        strokeRaf = requestAnimationFrame(tick);
      } else {
        strokeRaf = 0;
        state.knifeStrokeProg = 0;
        state.knifeStroking = false;
        if (!committed && commitFn) commitFn();
        scheduleRender();
      }
    };
    strokeRaf = requestAnimationFrame(tick);
  }

  function triggerKnifeCutWithStroke() {
    if (!state.knifeHeld || state.knifeStroking || state.stowingInFlight) return;
    if (state.parallelSliceId && state.phase === 'slice') {
      const parSl = state.slices.find(s => s.id === state.parallelSliceId);
      if (!parSl || (parSl.hi - parSl.lo) < 2.0 || state.thinAnimInFlight) return;
      playKnifeStrokeAndCommit(() => cutParallelSliceThinner());
      return;
    }
    if (state.heldSliceId) return;

    const executeBoardCut = () => {
      const doStrokeCut = () => playKnifeStrokeAndCommit(() => commitSingleKnifeCut(undefined, undefined, true, false));
      if (state.boardSlicesActive) animateBoardReconstruction(false, doStrokeCut);
      else doStrokeCut();
    };

    const threatened = getThreatenedEnFaceSpecs(state.sliceAxis, state.slicePos);
    if (threatened.length) {
      state.pendingEnFaceCut = { threatened, executeBoardCut };
      const assessBlind = state.sessionMode === 'assessment' && !state.reviewRevealed;
      const names = assessBlind
        ? 'an un-shaved surgical transection margin'
        : threatened.map(t => `<b>${t.label}</b>`).join(' &amp; ');
      const axL = state.sliceAxis === 'axial' ? 'axial' : 'sagittal';
      $('#efw-title').textContent = assessBlind
        ? 'Cut crosses an un-shaved en-face margin'
        : `Wrong plane — ${threatened[0].short} not shaved yet`;
      $('#efw-msg').innerHTML = `Your ${axL} cut plane crosses ${names} in the wrong plane. <b>RCPath G091</b> recommends shaving surgical transection ends <b>en face</b> before serial bread-slicing so a complete en-face margin section is preserved.`;
      $('#btn-efw-shave').textContent = assessBlind ? '✂ Shave en-face end first' : `✂ Shave ${threatened[0].short} en face first`;
      $('#enface-warn-modal').classList.remove('hidden');
      smoothReveal($('#enface-warn-modal .warn-modal-box'));
      return;
    }
    executeBoardCut();
  }

  // Sync thin-slice knife coordinate while inside Slice View (Parallel Slice Stage)!
  function syncParallelThinKnife(sl) {
    if (!sl || state.phase !== 'slice') return;
    const thick = sl.hi - sl.lo;
    if (thick < 2.0) {
      state.parThinPos = null;
      $('#slice-pos-out').value = `${thick.toFixed(1)} mm (min)`;
      return;
    }
    const loLim = Math.round((sl.lo + 0.5) * 2) / 2;
    const hiLim = Math.round((sl.hi - 0.5) * 2) / 2;
    const mid = Math.round(((sl.lo + sl.hi) * 0.5) * 2) / 2;
    const val = (state.parThinPos !== null && state.parThinPos >= loLim && state.parThinPos <= hiLim) ? state.parThinPos : mid;
    state.parThinPos = val;
    const topMm = Math.max(0, sl.hi - val).toFixed(1);
    const botMm = Math.max(0, val - sl.lo).toFixed(1);
    $('#slice-pos-out').value = `${topMm} + ${botMm} mm`;
  }

  function enterParallelSlice(sliceId, faceLetter, armBlock) {
    const sl = state.slices.find(s => s.id === sliceId);
    if (!sl) return;
    if (state.trayFocusMode) setTrayFocusMode(false);
    state.faceViewMode = null;
    state.smartMenuSegUid = null;
    state.parallelSliceId = sl.id;
    state.activeSliceId = sl.id;
    state.blockSource = sl.id;
    state.parThinPos = null;
    state.parallelPieces = null;
    state.thinAnimInFlight = false;
    state.blockPlacing = Boolean(armBlock);
    state.blockPosLocked = false;
    if (armBlock) state.knifeHeld = false;
    stage.classList.add('parallel-mode');
    stage.classList.toggle('mode-block', state.blockPlacing);
    stage.classList.toggle('mode-knife', state.knifeHeld);
    renderer.uploadSliceTexture(sl.id, sl.data.canvas);
    renderer.uploadCutTexture(sl.data.canvas);
    state.draft.sliceId = sl.id;
    const face = faceLetter || 'B';
    state.draft.face = `${sl.id}-${face}`;
    const sp = SITES[state.siteKey] || [-17, 4, 2];
    state.draft.centreUVmm = sl.axis === 'axial'
      ? [Math.round(sp[0] + 4), Math.round(sp[2] - 5)]
      : [Math.round(sp[2]), Math.round(sp[1])];
    $('#parallel-bar-label').textContent = `Slice View · ${sl.id} (${(sl.thickness || (sl.hi - sl.lo)).toFixed(1)} mm)`;
    const onBoardSeg = state.boardSegs.find(s => s.sliceId === sl.id);
    const canStow = Boolean(onBoardSeg && !sl.stowed);
    $('#btn-parallel-stow').classList.toggle('hidden', !canStow);
    $('#btn-exit-parallel').textContent = canStow ? '← Back to cut' : '← Exit slice view';
    syncParallelThinKnife(sl);
    state.pan = [0, 0];
    state.camName = '';
    if (sl.axis === 'axial') animateCameraTo(0, face === 'B' ? pi / 2 : -pi / 2, 460, 1.0);
    else animateCameraTo(face === 'B' ? -pi / 2 : pi / 2, 0, 460, 1.0);
    syncAllUI();
    updateStageBanner();
    scheduleRender();
  }

  function exitParallelSlice(skipCamReset) {
    if (!state.parallelSliceId) return;
    const wasHeld = state.heldSliceId === state.parallelSliceId;
    state.parallelSliceId = null;
    state.parThinPos = null;
    state.parallelPieces = null;
    state.thinAnimInFlight = false;
    state.blockPlacing = false;
    state.blockPosLocked = false;
    stage.classList.remove('parallel-mode', 'mode-block');
    updateSliceRange();
    if (!wasHeld && (state.phase === 'slice' || state.phase === 'block')) {
      state.activeSliceId = null;
    }
    if (!skipCamReset) {
      state.camName = '3D';
      animateCameraTo(-0.52, 0.29, 440, 1.0);
    }
    updateKnifeContour();
    syncAllUI();
    updateStageBanner();
    scheduleRender();
  }

  function setKnifeHeld(held) {
    const canHold = !state.preBegin && state.phase === 'slice' && state.gap === 0;
    state.knifeHeld = Boolean(held && canHold);
    if (state.knifeHeld) {
      state.blockPlacing = false;
      state.blockPosLocked = false;
      stage.classList.remove('mode-block');
      if (state.parallelSliceId) {
        const sl = state.slices.find(s => s.id === state.parallelSliceId);
        if (sl) syncParallelThinKnife(sl);
      } else {
        updateKnifeContour();
      }
    }
    stage.classList.toggle('mode-knife', state.knifeHeld);
    if (!state.knifeHeld && $('#hover-cursor-tip')) $('#hover-cursor-tip').style.display = 'none';
    syncAllUI();
    scheduleRender();
  }

  let rollAnimRaf = 0;
  function animateKnifeRollTo(targetRoll) {
    if (rollAnimRaf) cancelAnimationFrame(rollAnimRaf);
    const r0 = state.knifeRoll;
    if (Math.abs(targetRoll - r0) < 0.005) { state.knifeRoll = targetRoll; scheduleRender(); return; }
    const t0 = performance.now(), dur = 220;
    const tick = now => {
      const u = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - u, 3);
      state.knifeRoll = r0 + (targetRoll - r0) * e;
      scheduleRender();
      if (u < 1) rollAnimRaf = requestAnimationFrame(tick);
      else rollAnimRaf = 0;
    };
    rollAnimRaf = requestAnimationFrame(tick);
  }

  function flipKnifePlane(nextAxis) {
    if (!state.knifeHeld || state.phase !== 'slice' || state.parallelSliceId) return;
    const target = nextAxis || (state.sliceAxis === 'axial' ? 'sagittal' : 'axial');
    if (target === state.sliceAxis) return;
    if (state.boardSlicesActive) { state.boardSlicesActive = false; state.boardPieces = null; }
    state.sliceAxis = target;
    animateKnifeRollTo(target === 'axial' ? 0 : pi / 2);
    updateSliceRange();
    updateKnifeContour();
    const hud = $('#knife-hud');
    if (hud) {
      hud.classList.remove('flipped');
      void hud.offsetWidth;
      hud.classList.add('flipped');
    }
    syncAllUI();
    scheduleRender();
  }

  function armBlockPlacement(on) {
    if (!state.parallelSliceId || state.phase !== 'block') {
      state.blockPlacing = false;
      state.blockPosLocked = false;
      stage.classList.remove('mode-block');
      syncAllUI();
      scheduleRender();
      return;
    }
    state.blockPlacing = Boolean(on);
    state.blockPosLocked = false;
    if (state.blockPlacing) {
      state.knifeHeld = false;
      stage.classList.remove('mode-knife');
    }
    stage.classList.toggle('mode-block', state.blockPlacing);
    syncAllUI();
    scheduleRender();
  }

  function focusSlice(sliceId, faceLetter, snapPerp) {
    const sl = state.slices.find(s => s.id === sliceId);
    if (!sl) return;
    if (snapPerp) {
      enterParallelSlice(sliceId, faceLetter || 'B');
      return;
    }
    if (state.trayFocusMode) setTrayFocusMode(false);
    if (state.parallelSliceId) { state.parallelSliceId = null; stage.classList.remove('parallel-mode'); }
    state.activeSliceId = sliceId;
    renderer.uploadSliceTexture(sl.id, sl.data.canvas);
    renderer.uploadCutTexture(sl.data.canvas);
    state.draft.sliceId = sliceId;
    state.draft.face = `${sliceId}-${faceLetter || 'B'}`;
    updateSliceStripUI();
    updateBlockUI();
    updateStageBanner();
    scheduleRender();
  }

  // Non-overlapping Floating Action Window (NEVER overlaps the specimen! Connected via clean dashed SVG leader!)
  // Serves BOTH newly liberated slices (Inspect | Keep on board | ← Move to tray) AND Smart Short-Click piece menus!
  function updateCutPlanePopup() {
    const pop = $('#cut-plane-pop');
    const leaderSvg = $('#pop-leader');
    const targetSeg = state.heldSliceId
      ? state.boardSegs.find(s => s.sliceId === state.heldSliceId)
      : (state.smartMenuSegUid ? state.boardSegs.find(s => s.uid === state.smartMenuSegUid) : null);

    const show = Boolean(
      state.phase === 'slice' &&
      targetSeg &&
      !state.parallelSliceId &&
      !state.trayFocusMode &&
      !state.stowingInFlight &&
      !state.boardSlicesActive &&
      !state.faceViewMode
    );
    if (!show) {
      pop.classList.remove('show');
      leaderSvg.innerHTML = '';
      return;
    }

    const isSlice = targetSeg.kind === 'slice';
    const sl = isSlice ? state.slices.find(s => s.id === targetSeg.sliceId) : null;
    if (isSlice && sl) {
      const thick = Math.round((sl.hi - sl.lo) * 10) / 10;
      $('#cpp-title').textContent = `${sl.id} · ${thick.toFixed(1)} mm (${sl.axis === 'axial' ? 'Y' : 'X'} ${sl.lo >= 0 ? '+' : ''}${sl.lo.toFixed(1)}..${sl.hi >= 0 ? '+' : ''}${sl.hi.toFixed(1)})`;
      const isThick = thick > RCPATH_MAX_SLICE_MM && !state.hideThickReminder;
      $('#cpp-note').classList.toggle('hidden', !isThick);
      const thickStr = String(Number(thick.toFixed(1)));
      if (isThick) $('#cpp-note').textContent = `Just so you know: ${thickStr} mm slice — RCPath G091 recommends 3–5 mm.`;
      $('#btn-cut-inspect').classList.remove('hidden');
      $('#btn-cut-face-b').classList.add('hidden');
      $('#btn-cut-face-a').classList.add('hidden');
      $('#btn-cut-keep').classList.remove('hidden');
      $('#btn-cut-keep').textContent = state.heldSliceId === sl.id ? 'Keep on board' : 'Leave';
      $('#btn-cut-stow').classList.remove('hidden');
    } else {
      const stumpLabel = Number.isFinite(targetSeg.lo) && !Number.isFinite(targetSeg.hi)
        ? 'Upper specimen stump'
        : (!Number.isFinite(targetSeg.lo) && Number.isFinite(targetSeg.hi) ? 'Lower specimen stump' : 'Specimen segment');
      $('#cpp-title').textContent = stumpLabel;
      $('#cpp-note').classList.add('hidden');
      $('#btn-cut-inspect').classList.add('hidden');
      $('#btn-cut-face-b').classList.toggle('hidden', !targetSeg.hiCap);
      $('#btn-cut-face-a').classList.toggle('hidden', !targetSeg.loCap);
      $('#btn-cut-keep').classList.remove('hidden');
      $('#btn-cut-keep').textContent = 'Leave';
      $('#btn-cut-stow').classList.add('hidden');
    }
    pop.classList.add('show');

    // Place strictly OUTSIDE EVERY piece's projected 2D bounding box so it NEVER overlaps the specimen or top banner!
    const bb = state.specimenBBoxCss || { minX: 280, maxX: 620, minY: 140, maxY: 480, cssW: 840, cssH: 600, pieceBoxes: [] };
    const toCssX = state.W ? bb.cssW / state.W : 1, toCssY = state.H ? bb.cssH / state.H : 1;
    const anchorCoord = isSlice && sl
      ? sl.cutVal
      : (targetSeg.hiCap ? targetSeg.hiCap.coord : (targetSeg.loCap ? targetSeg.loCap.coord : state.centre[1]));
    const pt = targetSeg.axis === 'axial'
      ? [state.centre[0] + targetSeg.shift[0], anchorCoord + targetSeg.shift[1], state.centre[2] + targetSeg.shift[2]]
      : [anchorCoord + targetSeg.shift[0], state.centre[1] + targetSeg.shift[1], state.centre[2] + targetSeg.shift[2]];
    const [sx, sy] = projectPoint(pt[0], pt[1], pt[2]);
    const ax = sx * toCssX, ay = sy * toCssY;

    const popW = pop.offsetWidth || 214;
    const popH = pop.offsetHeight || 104;
    const boxes = bb.pieceBoxes || [];
    const overlapArea = (lx, ty) => {
      const rx = lx + popW, by = ty + popH;
      let area = 0;
      for (const b of boxes) {
        const ox = Math.max(0, Math.min(rx, b.maxX + 8) - Math.max(lx, b.minX - 8));
        const oy = Math.max(0, Math.min(by, b.maxY + 8) - Math.max(ty, b.minY - 8));
        area += ox * oy;
      }
      return area;
    };

    const rightEdgeX = Math.max(204, bb.cssW - popW - 12);
    const bandY = Math.max(82, Math.min(bb.cssH - popH - 58, ay - popH * 0.5));
    const targetBox = boxes.find(b => b.id === targetSeg.uid);
    const bandRightX = Math.min(rightEdgeX, Math.max(targetBox ? targetBox.maxX + 16 : rightEdgeX, rightEdgeX));

    const candidates = [
      { x: rightEdgeX, y: bandY }, // 1. Right margin aligned with the target slice!
      { x: rightEdgeX, y: Math.max(82, bb.cssH - popH - 60) }, // 2. Bottom-right open corner (clear of stomach cuff!)
      { x: rightEdgeX, y: 84 }, // 3. Top-right below Landmarks pill
      { x: Math.max(198, Math.min(rightEdgeX, (targetBox ? targetBox.minX : bb.minX) - popW - 16)), y: bandY }, // 4. Left-of-specimen band
    ];
    // Prefer zero-overlap slots; if tied, prefer right-band / bottom-right closest to target slice!
    let best = candidates[0], bestScore = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      // Use tight actual vertex check for exact overlap
      const ov = overlapArea(c.x, c.y);
      const dist = Math.hypot((c.x + popW * 0.5) - ax, (c.y + popH * 0.5) - ay);
      const score = (ov > 0 ? ov * 1000 : 0) + dist + (i === 2 ? 180 : 0);
      if (score < bestScore) { bestScore = score; best = c; }
    }
    const leftPx = best.x, topPx = best.y;
    pop.style.left = Math.round(leftPx) + 'px';
    pop.style.top = Math.round(topPx) + 'px';
    pop.style.transform = 'none';

    // Crisp dashed SVG leader connecting popover edge straight to the target piece on the cut plane
    const lx = leftPx > ax ? leftPx : (leftPx + popW < ax ? leftPx + popW : leftPx + popW * 0.5);
    const ly = topPx + popH * 0.5;
    leaderSvg.innerHTML = `<line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="#34d399cc" stroke-width="1.6" stroke-dasharray="4,3"/>`
      + `<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="4" fill="#34d399" stroke="#071b22" stroke-width="1.5"/>`;
  }

  // Reconstructed PiP gentle orbit animation loop while Slice Tray Main View is open!
  let pipAnimRaf = 0;
  function setTrayFocusMode(on) {
    state.trayFocusMode = Boolean(on);
    stage.classList.toggle('tray-focus-mode', state.trayFocusMode);
    if (state.trayFocusMode) {
      if (!state.traySelectedSliceId && state.slices.length) {
        state.traySelectedSliceId = state.activeSliceId || state.slices[0].id;
      }
      renderSliceGallery();
      smoothReveal($('#slice-gallery'));
      smoothReveal($('#pip-header'));
      setTimeout(resize, 60);
      setTimeout(resize, 480);
      if (pipAnimRaf) cancelAnimationFrame(pipAnimRaf);
      const tickPiP = () => {
        if (!state.trayFocusMode) { pipAnimRaf = 0; return; }
        state.yaw += 0.008;
        state.pitch = 0.26;
        scheduleRender();
        pipAnimRaf = requestAnimationFrame(tickPiP);
      };
      pipAnimRaf = requestAnimationFrame(tickPiP);
    } else {
      if (pipAnimRaf) { cancelAnimationFrame(pipAnimRaf); pipAnimRaf = 0; }
      setTimeout(resize, 60);
      setTimeout(resize, 480);
    }
    updateSliceStripUI();
    updateStageBanner();
    scheduleRender();
  }

  // Interactive Clicked-Slice Learning Inspector inside Tray View (hover over canvas for live anatomical component labels!)
  function renderSelectedTrayInspector() {
    const box = $('#sg-inspector');
    const sl = state.slices.find(s => s.id === state.traySelectedSliceId);
    if (!sl || !sl.data) {
      box.classList.remove('show');
      return;
    }
    box.classList.add('show');
    const assessBlind = state.sessionMode === 'assessment' && !state.reviewRevealed;
    $('#sgi-title').textContent = `${sl.id} · ${sl.axis === 'axial' ? 'Axial' : 'Sagittal'} (${sl.cutVal >= 0 ? '+' : ''}${sl.cutVal.toFixed(1)} mm · FOV ${Math.round(sl.data.span)} mm)`;
    $('#sgi-live').textContent = assessBlind
      ? 'Assessment mode: hover labels hidden until review'
      : 'Hover across the slice cross-section to label structures & inked margins';

    const sgiCanvas = $('#sgi-canvas');
    const sgiCtx = sgiCanvas.getContext('2d');
    sgiCtx.fillStyle = '#051014';
    sgiCtx.fillRect(0, 0, 236, 236);
    sgiCtx.drawImage(sl.data.canvas, 4, 4, 228, 228);

    const chips = [];
    if (!assessBlind && sl.data.hasTumour) chips.push(['Tumour', '#ef4679']);
    if (sl.data.hasParenchyma) chips.push(['Parenchyma', '#eea562']);
    if (sl.data.hasBowel) chips.push(['Duodenal wall', '#d37a6e']);
    if (sl.data.hasDuct) chips.push(['Main pancreatic duct', '#68dcee']);
    if (sl.data.hasCBD) chips.push(['Common bile duct', '#97c164']);
    for (const mId of (sl.data.presentMargins || [])) {
      const r = REGION_BY_ID[mId];
      if (r) chips.push([r.short + (state.inkHexMap[mId] ? ' (inked)' : ''), state.inkHexMap[mId] || r.defaultHex]);
    }
    $('#sgi-legend').innerHTML = chips.map(([lbl, col]) =>
      `<span class="sgi-leg-chip"><span class="sgi-leg-dot" style="background:${col}"></span>${lbl}</span>`
    ).join('');

    $('#sgi-btn-sample').onclick = () => {
      state.blockSource = sl.id;
      setTrayFocusMode(false);
      if (state.phase !== 'block') setPhase('block');
      enterParallelSlice(sl.id, 'B', true);
    };
    $('#sgi-btn-3d').onclick = () => {
      enterParallelSlice(sl.id, 'B', false);
      syncAllUI();
    };
  }

  function renderSliceGallery() {
    const grid = $('#sg-grid');
    const assessBlind = state.sessionMode === 'assessment' && !state.reviewRevealed;
    $('#sg-heading').textContent = `Serial Slices Bench Tray (${state.slices.length})`;
    if (!state.slices.length) {
      $('#sg-inspector').classList.remove('show');
      grid.innerHTML = '<div style="color:#9ac0c5;font-size:12px;padding:10px">No serial slices cut yet. Pick up the 3D PM40 knife in <b>02 Slice</b> to slice the specimen.</div>';
      return;
    }
    renderSelectedTrayInspector();
    grid.replaceChildren();
    state.slices.forEach(sl => {
      const card = document.createElement('div');
      card.className = 'sg-card' + (state.traySelectedSliceId === sl.id ? ' sel' : '');
      const tags = (assessBlind ? sl.data.detectedTags.filter(t => t !== 'Tumour') : sl.data.detectedTags);
      const hiImg = sl.data.canvas.toDataURL('image/png');
      card.innerHTML = `
        <img src="${hiImg}" alt="${sl.id} cross-section">
        <div class="sg-title"><span>${sl.id} · ${sl.axis === 'axial' ? 'Axial' : 'Sagittal'}</span><span>${sl.cutVal >= 0 ? '+' : ''}${sl.cutVal.toFixed(1)} mm</span></div>
        <div class="stags" style="margin-top:4px">${tags.map(t => `<span class="stag${t === 'Tumour' ? ' tum' : ''}">${t}</span>`).join('')}</div>
        <div class="sg-actions">
          <button type="button" class="sg-act" data-act="block">+ Add Block</button>
        </div>
      `;
      card.onmouseenter = () => { state.pipHoveredSliceId = sl.id; scheduleRender(); };
      card.onmouseleave = () => { state.pipHoveredSliceId = null; scheduleRender(); };
      card.querySelector('[data-act="block"]').onclick = e => {
        e.stopPropagation();
        state.blockSource = sl.id;
        setTrayFocusMode(false);
        if (state.phase !== 'block') setPhase('block');
        enterParallelSlice(sl.id, 'B', true);
      };
      // Clicking a slice in Tray View DOES NOT close Tray View — it pins its cut-plane highlight in the top-right 3D PiP & opens interactive hover labels!
      card.onclick = () => {
        state.traySelectedSliceId = sl.id;
        state.pipHoveredSliceId = sl.id;
        renderSliceGallery();
        scheduleRender();
      };
      grid.append(card);
    });
  }

  // 3-Step Workflow Phase Switching (01 Ink → 02 Slice → 03 Block)
  function setPhase(phase) {
    const prevPhase = state.phase;
    const next = (phase === 'ink' || phase === 'slice' || phase === 'block') ? phase : 'ink';
    state.phase = next;
    document.body.classList.toggle('phase-ink', next === 'ink');
    document.body.classList.toggle('phase-block', next === 'block');
    if (next === 'ink' && state.trayFocusMode) setTrayFocusMode(false);
    if (next !== 'slice' && state.boardSlicesActive) {
      state.boardSlicesActive = false;
      state.boardPieces = null;
    }
    if (next !== 'slice') {
      state.knifeHeld = false;
      state.faceViewMode = null;
      state.smartMenuSegUid = null;
      state.hoveredPickId = 0;
      stage.classList.remove('piece-hover', 'mode-knife');
    }
    if (next !== 'block') {
      state.blockPlacing = false;
      state.blockPosLocked = false;
      stage.classList.remove('mode-block');
    }
    if (next !== 'slice' && state.heldSliceId) {
      const sl = state.slices.find(s => s.id === state.heldSliceId);
      if (sl) sl.stowed = true;
      state.boardSegs = state.boardSegs.filter(s => s.sliceId !== state.heldSliceId);
      state.heldSliceId = null;
      state.flyingSlab = null;
      if (next !== 'block') state.activeSliceId = null;
    }
    if (next === 'ink' && state.parallelSliceId) {
      state.parallelSliceId = null;
      state.parThinPos = null;
      state.parallelPieces = null;
      state.thinAnimInFlight = false;
      stage.classList.remove('parallel-mode');
      setView('3D');
    }
    stage.classList.toggle('mode-ink', next === 'ink');
    stage.classList.toggle('mode-block', next === 'block' && Boolean(state.parallelSliceId && state.blockPlacing));

    if (next === 'slice') {
      state.activeSliceId = state.parallelSliceId || state.heldSliceId || null;
      updateSliceRange();
      updateKnifeContour();
    } else if (next === 'block') {
      // Entering 03 Block automatically brings up Slice View when slices exist!
      if (state.trayFocusMode) setTrayFocusMode(false);
      if (state.slices.length) {
        const cur = state.slices.find(s => s.id === state.parallelSliceId)
          || state.slices.find(s => s.id === state.blockSource)
          || state.slices.find(s => s.data && s.data.hasTumour)
          || state.slices[0];
        if (cur && state.parallelSliceId !== cur.id) {
          enterParallelSlice(cur.id, 'B', false);
        }
      }
    }
    updateStageBanner();
    syncAllUI();
    resize();
    setTimeout(resize, 80);
    if (next === 'ink' && !state.preBegin && prevPhase !== 'ink') {
      triggerBottlesPlop();
    } else if (next === 'slice') {
      smoothReveal($('#panel-slice'));
    } else if (next === 'block') {
      smoothReveal($('#panel-block'));
    }
    scheduleRender();
  }

  // Stage banner removed cleanly (replaced by top-center feedback link!)
  function updateStageBanner() {}

  // Procedure Setup
  function setupProcedure(resetCam) {
    const prevSite = state.siteKey;
    const { head, body } = getProcedureFlags();
    const valid = Object.keys(SITES).filter((k, i) => (i < 4 ? head : body));
    const el = $('#site');
    el.replaceChildren(...valid.map(k => new Option(k, k)));
    state.siteKey = valid.includes(prevSite) ? prevSite : valid[0];
    el.value = state.siteKey;

    state.gap = 0; $('#gap').value = '0'; $('#gap').setAttribute('aria-valuetext', '0%'); $('#amount').value = '0%';
    state.zoom = 1.0; state.pan = [0, 0];
    state.knifeHeld = false; state.blockPlacing = false; state.blockPosLocked = false;
    state.boardSegs = []; state.nextSegId = 1; state.lastCutCoord = null;
    state.faceViewMode = null; state.faceRefCoord = null;
    state.hoveredPickId = 0; state.smartMenuSegUid = null;
    state.parThinPos = null; state.parallelPieces = null; state.thinAnimInFlight = false;
    state.pendingThickStow = null; state.pendingEnFaceCut = null;
    state.hoveredShaveKey = null; state.flyingWafer = null;
    state.lastBoardPieces = null;
    state.openCuts = []; state.singleCut = null; state.trimmedVoids = [];
    state.slices = []; state.nextSliceNum = 1; state.activeSliceId = null; state.isolatePiece = null;
    state.heldSliceId = null; state.parallelSliceId = null; state.flyingSlab = null;
    state.boardSlicesActive = false; state.boardPieces = null; state.stowingInFlight = false;
    stage.classList.remove('parallel-mode', 'piece-hover', 'mode-knife', 'mode-block', 'knife-hover-ui');
    $('#btn-return-3d').classList.add('hidden');
    $('#thick-slice-modal').classList.add('hidden');
    $('#enface-warn-modal').classList.add('hidden');
    $('#shave-targets').replaceChildren();
    $('#pop-leader').innerHTML = '';
    renderer.clearSliceTextures();
    state.sliceAxis = head ? 'axial' : 'sagittal';
    state.knifeRoll = head ? 0 : pi / 2;
    state.slicePos = head ? 10.0 : 55.0;
    state.blocks = []; state.groupCounters = {}; state.selectedBlockId = null;
    state.blockSource = 'enface';

    buildLandmarks();
    updateSliceRange();
    updateKnifeContour();
    if (resetCam) setView('3D');
    syncAllUI();
    scheduleRender();
  }

  function updateSliceRange() {
    const { head, body } = getProcedureFlags();
    if (state.sliceAxis === 'axial') {
      state.sliceMin = head ? -22 : -6;
      state.sliceMax = head ? 20 : 28;
      if (state.slicePos < state.sliceMin || state.slicePos > state.sliceMax) state.slicePos = head ? 6.0 : 12.0;
    } else {
      state.sliceMin = head ? -32 : 20;
      state.sliceMax = body ? 115 : 10;
      if (state.slicePos < state.sliceMin || state.slicePos > state.sliceMax) state.slicePos = body ? 55.0 : -15.0;
    }
    $('#slice-pos-out').value = `${state.sliceAxis === 'axial' ? 'Y' : 'X'} = ${state.slicePos >= 0 ? '+' : ''}${state.slicePos.toFixed(1)} mm`;
  }

  // ============================================================
  // Phase 1: Tactile 5-Colour Ink Palette
  // ============================================================
  function paintRegion(regionId, hexOverride, recordUndo = true) {
    if (!REGION_BY_ID[regionId]) return;
    const hex = hexOverride || state.sopColors[regionId].hex;
    const prev = state.inkHexMap[regionId] || null;
    if (prev === hex) return;
    if (recordUndo) {
      pushUndo('ink ' + REGION_BY_ID[regionId].short, () => {
        if (prev) state.inkHexMap[regionId] = prev;
        else delete state.inkHexMap[regionId];
        refreshAllSliceTextures();
      }, { undoType: 'ink', regionId, prevHex: prev });
    }
    state.inkHexMap[regionId] = hex;
    refreshAllSliceTextures();
    logEvent('ink', { surface: REGION_BY_ID[regionId].key, colourHex: hex });
    syncInkUI();
    renderChecklist();
    scheduleRender();
  }

  function syncInkUI() {
    const hasHead = getProcedureFlags().head;
    $('#ink-unavailable').classList.toggle('hidden', hasHead);
    $('#ink-controls').classList.toggle('hidden', !hasHead);
    if (!hasHead) return;

    const list = $('#palette-list');
    list.replaceChildren();
    SURFACE_REGIONS.forEach(r => {
      const sc = state.sopColors[r.id];
      const painted = Boolean(state.inkHexMap[r.id]);
      const item = document.createElement('div');
      item.className = 'pal-item' + (state.activeBrushRegion === r.id ? ' active' : '');
      item.onmouseenter = () => { state.highlightRegion = r.id; scheduleRender(); };
      item.onmouseleave = () => { state.highlightRegion = 0; scheduleRender(); };
      item.onclick = () => {
        state.activeBrushRegion = r.id;
        syncInkUI();
        updateStageBanner();
      };

      // Swatch + small colour customiser
      const swWrap = document.createElement('div');
      swWrap.className = 'pal-swatch-wrap';
      const dot = document.createElement('div');
      dot.className = 'pal-dot';
      dot.style.background = sc.hex;
      dot.textContent = r.code;
      const editLab = document.createElement('label');
      editLab.className = 'pal-edit';
      editLab.title = 'Customise ink colour to local lab SOP';
      editLab.textContent = '✎';
      editLab.onclick = e => e.stopPropagation();
      const colIn = document.createElement('input');
      colIn.type = 'color';
      colIn.value = sc.hex;
      colIn.setAttribute('aria-label', 'Change ink colour for ' + r.label);
      colIn.oninput = e => {
        state.sopColors[r.id] = { hex: e.target.value, name: 'Custom' };
        if (state.inkHexMap[r.id]) {
          state.inkHexMap[r.id] = e.target.value;
          refreshAllSliceTextures();
        }
        syncInkUI();
        renderChecklist();
        scheduleRender();
      };
      editLab.append(colIn);
      swWrap.append(dot, editLab);

      const info = document.createElement('div');
      info.className = 'pal-info';
      info.innerHTML = `<b>${r.label}</b><span>${sc.name} · ${painted ? 'Painted ✓' : r.rule}</span>`;

      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'pal-paint-btn';
      pBtn.textContent = painted ? '✓' : 'Paint';
      pBtn.onclick = e => {
        e.stopPropagation();
        state.activeBrushRegion = r.id;
        paintRegion(r.id, state.sopColors[r.id].hex, true);
      };

      item.append(swWrap, info, pBtn);
      list.append(item);
    });
  }

  function runInkCheck() {
    const matched = [], mismatched = [], missing = [];
    SURFACE_REGIONS.forEach(r => {
      const cur = state.inkHexMap[r.id];
      const expected = state.sopColors[r.id].hex;
      if (!cur) missing.push(r);
      else if (cur.toLowerCase() === expected.toLowerCase()) matched.push(r);
      else mismatched.push(r);
    });
    const cls = missing.length === 0 && mismatched.length === 0 ? 'ok' : 'warn';
    const parts = [`Inking check (${matched.length}/5 matched SOP colours).`];
    if (mismatched.length) parts.push('Wrong colour on: ' + mismatched.map(r => `${r.label} (expected ${state.sopColors[r.id].name})`).join(', ') + '.');
    if (missing.length) parts.push('Remaining un-inked: ' + missing.map(r => r.label).join(', ') + '.');
    if (!missing.length && !mismatched.length) parts.push('All 5 anatomical surfaces match your SOP key.');
    parts.push('Remember: <1 mm clearance rule applies to SMA/SMV/Posterior; anterior surface requires breach.');
    const box = document.createElement('div');
    box.className = `callout ${cls} ansc-card-in`;
    box.style.marginTop = '7px';
    $('#ink-feedback').replaceChildren(box);
    streamAffectText(box, parts.join(' '), { speed: 42, status: 'Checking SOP margins…', doneLabel: 'SOP Ink Check' });
    const boardFb = $('#ink-board-feedback');
    if (boardFb) {
      boardFb.classList.remove('hidden', 'warn');
      if (cls === 'warn') boardFb.classList.add('warn');
      boardFb.textContent = parts.slice(0, 2).join(' ');
    }
    logEvent('check_ink', { matched: matched.length, mismatched: mismatched.length, missing: missing.length });
  }

  function refreshAllSliceTextures() {
    const assess = state.sessionMode === 'assessment';
    for (const sl of state.slices) {
      sl.data.renderFaceTexture(state.inkHexMap, assess, state.reviewRevealed);
      sl.thumb = sl.data.makeSliceThumb();
      renderer.uploadSliceTexture(sl.id, sl.data.canvas);
    }
    const cur = getActiveSlice();
    if (cur) renderer.uploadCutTexture(cur.data.canvas);
    for (const blk of state.blocks) {
      if (!blk.isEnFace) {
        const sl = state.slices.find(s => s.id === blk.sliceId);
        if (sl) {
          blk.thumb = renderBlockThumbnail(sl.data, blk.centreUVmm, blk.sizeMm, blk.rotationDeg);
          blk.analysis = analyzeBlockOnCutFace(sl.data, blk.centreUVmm, blk.sizeMm, blk.rotationDeg, state.inkHexMap);
        }
      }
    }
    updateSliceStripUI();
    updateTrayUI();
    updateBlockUI();
  }

  // ============================================================
  // Phase 2: Unified Segment-Based 1-Knife-Cut Engine
  // - 1st cut splits specimen into 2 stumps (0 slices yet)
  // - 2nd+ cut starts directly from current piece positions (NEVER snaps back to whole!)
  // - Zero orphaned floating caps (caps bound strictly to living boardSegs!)
  // - Silent < 2.8 mm residual removal (no toast message!)
  // - 3 actions: Inspect | Keep on board | ← Move to tray (with RCPath G091 >5.5 mm thick-slice tip!)
  // ============================================================
  // Paper-thin sliver grace cutoff: ONLY ultra-thin < 1.0 mm slivers disappear silently; anything >= 1.0 mm is kept!
  const GRACE_MM = 1.0;
  const RCPATH_MAX_SLICE_MM = 5.5; // RCPath G091 / ICCR target: 3–5 mm axial slices
  let segAnimRaf = 0;

  function makeBoardSeg({ kind, axis, lo, hi, loCap, hiCap, sliceId, shift, scale }) {
    const idNum = state.nextSegId++;
    const pivot = axis === 'axial'
      ? [state.centre[0], Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) * 0.5 : (Number.isFinite(lo) ? lo : (Number.isFinite(hi) ? hi : 0)), state.centre[2]]
      : [Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) * 0.5 : (Number.isFinite(lo) ? lo : (Number.isFinite(hi) ? hi : 0)), state.centre[1], state.centre[2]];
    return {
      pickId: (idNum % 240) + 1,
      uid: 'SEG_' + idNum,
      kind, axis, lo, hi,
      loCap: loCap || null,
      hiCap: hiCap || null,
      sliceId: sliceId || null,
      shift: shift ? [...shift] : [0, 0, 0],
      scale: scale !== undefined ? scale : 1.0,
      pivot,
    };
  }

  function computeBalancedTargets(segs, extraAroundSliceId) {
    // Order segments from low -> high along cut axis, separated cleanly on the exact same plane!
    const sorted = segs.slice().sort((a, b) => {
      const ma = Number.isFinite(a.lo) ? a.lo : (a.hi - 20);
      const mb = Number.isFinite(b.lo) ? b.lo : (b.hi - 20);
      return ma - mb;
    });
    const n = sorted.length;
    const baseSep = n <= 2 ? 18 : n <= 3 ? 15 : n <= 5 ? 11.5 : 8.5;
    // Compute cumulative spacing around center so held slice gets extra clear breathing room
    const positions = [0];
    for (let i = 1; i < n; i++) {
      const prev = sorted[i - 1], cur = sorted[i];
      const boost = extraAroundSliceId && (prev.sliceId === extraAroundSliceId || cur.sliceId === extraAroundSliceId) ? 6 : 0;
      positions.push(positions[i - 1] + baseSep + boost);
    }
    const mid = (positions[0] + positions[n - 1]) * 0.5;
    const targets = new Map();
    sorted.forEach((seg, idx) => {
      const off = positions[idx] - mid;
      targets.set(seg.uid, seg.axis === 'axial' ? [0, off, 0] : [off, 0, 0]);
    });
    return targets;
  }

  // Smoothly animate ALL current boardSegs from their EXACT current positions -> balanced separated targets!
  function animateBoardSegsLayout(dur = 1150, extraAroundSliceId = null, onDone = null) {
    if (segAnimRaf) cancelAnimationFrame(segAnimRaf);
    if (!state.boardSegs.length) {
      if (onDone) onDone();
      scheduleRender();
      return;
    }
    const starts = new Map(state.boardSegs.map(s => [s.uid, [...s.shift]]));
    const targets = computeBalancedTargets(state.boardSegs, extraAroundSliceId);
    const t0 = performance.now();
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur);
      const u = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      for (const seg of state.boardSegs) {
        const s0 = starts.get(seg.uid) || seg.shift;
        const s1 = targets.get(seg.uid) || [0, 0, 0];
        seg.shift = [
          s0[0] + (s1[0] - s0[0]) * u,
          s0[1] + (s1[1] - s0[1]) * u,
          s0[2] + (s1[2] - s0[2]) * u,
        ];
      }
      scheduleRender();
      if (p < 1) segAnimRaf = requestAnimationFrame(tick);
      else { segAnimRaf = 0; if (onDone) onDone(); }
    };
    segAnimRaf = requestAnimationFrame(tick);
  }

  function advanceKnifeAfterCut(fromCoord, directionDown = true) {
    const minP = state.sliceMin, maxP = state.sliceMax;
    let nextP = directionDown ? fromCoord - 5.0 : fromCoord + 5.0;
    if (nextP < minP) nextP = Math.min(maxP, fromCoord + 5.0);
    if (nextP > maxP) nextP = Math.max(minP, fromCoord - 5.0);
    state.slicePos = Math.round(nextP * 2) / 2;
    $('#slice-pos-out').value = `${state.sliceAxis === 'axial' ? 'Y' : 'X'} = ${state.slicePos >= 0 ? '+' : ''}${state.slicePos.toFixed(1)} mm`;
  }

  function commitSingleKnifeCut(cutCoordOverride, axisOverride, recordUndo = true, autoStow = false, suppressLog = false) {
    if (state.gap > 0) return { kind: 'blocked' };
    const axis = axisOverride || state.sliceAxis;
    const c = cutCoordOverride !== undefined ? cutCoordOverride : state.slicePos;

    // Ensure boardSegs starts with 1 intact whole specimen piece if untouched
    if (!state.boardSegs.length) {
      state.boardSegs = [makeBoardSeg({ kind: 'stump', axis, lo: -Infinity, hi: Infinity, shift: [0, 0, 0] })];
    }

    // Find which living segment on the board contains cut plane c
    const segIdx = state.boardSegs.findIndex(s => s.axis === axis && c > s.lo + 0.35 && c < s.hi - 0.35);
    if (segIdx < 0) return { kind: 'blocked' };

    const cutData = buildCutFaceData(
      meshes, getActiveDrawList(), getLesionScale(), getPartsOffset(),
      axis, c, state.inkHexMap, state.sessionMode === 'assessment'
    );
    if (!cutData) return { kind: 'empty' };

    const host = state.boardSegs[segIdx];
    const cutId = 'CUT_' + axis + '_' + c.toFixed(1) + '_' + state.nextSegId;
    renderer.uploadSliceTexture(cutId, cutData.canvas);
    renderer.uploadCutTexture(cutData.canvas);
    const cutCap = { sliceId: cutId, data: cutData, coord: c };
    state.openCuts.push({ id: cutId, axis, coord: c, data: cutData });
    state.lastCutCoord = c;
    state.faceRefCoord = c;
    state.smartMenuSegUid = null;

    // Snapshot for Undo
    const prevSegsSnap = state.boardSegs.map(s => Object.assign({}, s, { shift: [...s.shift] }));
    const prevSlicesLen = state.slices.length;

    // Build two daughter segments starting AT host.shift (ZERO snap back to whole specimen!)
    const loFinite = Number.isFinite(host.lo);
    const hiFinite = Number.isFinite(host.hi);
    const loThick = loFinite ? (c - host.lo) : Infinity;
    const hiThick = hiFinite ? (host.hi - c) : Infinity;

    const subLo = makeBoardSeg({
      kind: loFinite ? 'slice' : 'stump',
      axis, lo: host.lo, hi: c,
      loCap: host.loCap, hiCap: cutCap,
      shift: [...host.shift], scale: 1.0,
    });
    const subHi = makeBoardSeg({
      kind: hiFinite ? 'slice' : 'stump',
      axis, lo: c, hi: host.hi,
      loCap: cutCap, hiCap: host.hiCap,
      shift: [...host.shift], scale: 1.0,
    });

    // SILENT 2–3 mm grace rule: any tiny finite floating sliver < 2.8 mm is automatically removed (NO message!)
    const keepLo = !loFinite || loThick >= GRACE_MM;
    const keepHi = !hiFinite || hiThick >= GRACE_MM;
    const replacements = [];
    if (keepLo) replacements.push(subLo);
    if (keepHi) replacements.push(subHi);

    // Replace host segment in place with its surviving daughters
    state.boardSegs.splice(segIdx, 1, ...replacements);

    // CASE 1: 1st knife cut of intact specimen (both daughters are infinite-ended stumps -> 0 slices liberated!)
    if (!loFinite && !hiFinite) {
      if (!autoStow) {
        animateBoardSegsLayout(1050, null);
        advanceKnifeAfterCut(c, true);
        if (recordUndo) {
          pushUndo('1st knife cut', () => {
            state.boardSegs = prevSegsSnap;
            state.openCuts.pop();
          }, { undoType: 'cut', coord: c, axis });
        }
      }
      if (!suppressLog) logEvent('knife_cut_first', { axis, coordMm: Number(c.toFixed(1)) });
      updateKnifeContour();
      updateStageBanner();
      syncAllUI();
      scheduleRender();
      return { kind: 'first_cut', coord: c };
    }

    // CASE 2: 2nd+ knife cut — register any newly formed finite bread-slice(s) in state.slices!
    const registerSliceForSeg = (seg, reuseSliceId) => {
      const midVal = (seg.lo + seg.hi) * 0.5;
      const midData = buildCutFaceData(
        meshes, getActiveDrawList(), getLesionScale(), getPartsOffset(),
        axis, midVal, state.inkHexMap, state.sessionMode === 'assessment'
      ) || cutData;
      const thick = Math.round((seg.hi - seg.lo) * 10) / 10;
      let slObj;
      if (reuseSliceId) {
        slObj = state.slices.find(s => s.id === reuseSliceId);
        if (slObj) {
          slObj.lo = seg.lo; slObj.hi = seg.hi; slObj.cutVal = midVal;
          slObj.thickness = thick; slObj.lastCutCoord = c;
          slObj.data = midData; slObj.thumb = midData.makeSliceThumb();
          slObj.ringLines = computePlaneRingLines(axis, midVal);
        }
      }
      if (!slObj) {
        slObj = {
          id: 'S' + state.nextSliceNum++,
          axis, cutVal: midVal, lo: seg.lo, hi: seg.hi,
          lastCutCoord: c,
          thickness: thick,
          stowed: Boolean(autoStow),
          data: midData,
          thumb: midData.makeSliceThumb(),
          ringLines: computePlaneRingLines(axis, midVal),
        };
        state.slices.push(slObj);
      }
      renderer.uploadSliceTexture(slObj.id, slObj.data.canvas);
      seg.sliceId = slObj.id;
      seg.loCap = { sliceId: slObj.id, data: slObj.data, coord: seg.lo };
      seg.hiCap = { sliceId: slObj.id, data: slObj.data, coord: seg.hi };
      return slObj;
    };

    let primarySlice = null;
    if (host.kind === 'slice' && host.sliceId) {
      // User cut through a kept thick slice on the board -> subdivide it cleanly!
      if (keepHi && keepLo) {
        registerSliceForSeg(subHi, host.sliceId);
        primarySlice = registerSliceForSeg(subLo, null);
      } else if (keepHi) {
        primarySlice = registerSliceForSeg(subHi, host.sliceId);
      } else if (keepLo) {
        primarySlice = registerSliceForSeg(subLo, host.sliceId);
      } else {
        // Both halves were < 2.8 mm grace — silently removed
        state.slices = state.slices.filter(s => s.id !== host.sliceId);
      }
    } else {
      // Standard serial cut on a stump: the finite daughter becomes the new liberated slice S#!
      if (keepHi && hiFinite) primarySlice = registerSliceForSeg(subHi, null);
      if (keepLo && loFinite) primarySlice = registerSliceForSeg(subLo, null);
    }

    // If autoStow (Auto 8-slice), remove the slice seg from boardSegs immediately
    if (autoStow && primarySlice) {
      primarySlice.stowed = true;
      state.boardSegs = state.boardSegs.filter(s => s.sliceId !== primarySlice.id);
    }

    if (!autoStow) {
      if (primarySlice) {
        state.heldSliceId = primarySlice.id;
        state.activeSliceId = primarySlice.id;
        state.lastCutCoord = primarySlice.cutVal;
        state.faceRefCoord = primarySlice.cutVal;
        // Smooth continuation animation from CURRENT piece positions (never snaps back to whole!)
        animateBoardSegsLayout(1180, primarySlice.id);
      } else {
        // Grace-trimmed residual silently removed — smoothly re-balance remaining pieces
        animateBoardSegsLayout(650, null);
        advanceKnifeAfterCut(c, true);
      }
    }

    if (recordUndo) {
      pushUndo(primarySlice ? 'slice ' + primarySlice.id : 'knife cut', () => {
        state.boardSegs = prevSegsSnap;
        state.slices.length = prevSlicesLen;
        state.openCuts.pop();
        state.heldSliceId = null;
        state.smartMenuSegUid = null;
        if (state.parallelSliceId && !state.slices.some(s => s.id === state.parallelSliceId)) {
          state.parallelSliceId = null; stage.classList.remove('parallel-mode');
        }
      }, { undoType: 'slice', cutVal: c, axis });
    }

    if (primarySlice && !suppressLog) {
      logEvent('slice', { sliceId: primarySlice.id, axis, coordMm: Number(c.toFixed(1)), thicknessMm: primarySlice.thickness, structures: primarySlice.data.detectedTags });
    }
    updateSliceStripUI();
    updateKnifeContour();
    renderChecklist();
    updateStageBanner();
    syncAllUI();
    scheduleRender();
    return primarySlice ? { kind: 'slice', slice: primarySlice } : { kind: 'grace_trimmed' };
  }

  // Convert a screen-space vector (vx = right, vy = up, vz = toward viewer) into world space via R^T
  function viewVecToWorld(vx, vy, vz) {
    const A = Math.cos(state.yaw), B = Math.sin(state.yaw), C = Math.cos(state.pitch), D = Math.sin(state.pitch);
    return [
      A * vx + B * D * vy - B * C * vz,
      C * vy + D * vz,
      B * vx - A * D * vy + A * C * vz,
    ];
  }

  // Keep currently held slice right on the board (3rd option!) so user can keep slicing it or click it later!
  function keepSliceOnBoard() {
    state.heldSliceId = null;
    state.smartMenuSegUid = null;
    state.pendingThickStow = null;
    $('#thick-slice-modal').classList.add('hidden');
    $('#cut-plane-pop').classList.remove('show');
    $('#pop-leader').innerHTML = '';
    animateBoardSegsLayout(520, null);
    updateKnifeContour();
    updateStageBanner();
    syncAllUI();
    scheduleRender();
  }

  // RCPath G091 Thick-Slice Check + Animated Stow into Left Slice Tray (works for held slice OR any kept slice on board!)
  function requestStowSlice(sliceId, bypassThickTip = false, onDone = null) {
    if (state.stowingInFlight) return;
    const id = sliceId || state.heldSliceId || (state.smartMenuSegUid && state.boardSegs.find(s => s.uid === state.smartMenuSegUid)?.sliceId);
    const sl = id ? state.slices.find(s => s.id === id) : null;
    const seg = id ? state.boardSegs.find(s => s.sliceId === id) : null;
    if (!sl || !seg) {
      state.heldSliceId = null;
      state.smartMenuSegUid = null;
      if (onDone) onDone();
      syncAllUI();
      scheduleRender();
      return;
    }

    // RCPath G091 / ICCR gentle "Just so you know" slice thickness reminder (dismissible with "Don't show me this again")
    const thick = Math.round((sl.hi - sl.lo) * 10) / 10;
    if (!bypassThickTip && !state.hideThickReminder && thick > RCPATH_MAX_SLICE_MM) {
      state.pendingThickStow = { sliceId: sl.id, onDone };
      const thickStr = String(Number(thick.toFixed(1)));
      const hideChk = $('#chk-tsm-hide');
      if (hideChk) hideChk.checked = false;
      $('#tsm-title').textContent = `Just so you know — ${thickStr} mm slice`;
      $('#tsm-msg').innerHTML = `<b>RCPath G091</b> &amp; ICCR axial slicing guidelines recommend <b>3–5 mm</b> serial slices perpendicular to the duodenum so formalin penetrates evenly and closest margin involvement (&lt;1 mm) is not missed between cuts. You can thin <b>${sl.id}</b> in Slice View, keep it on the board, or move it straight to the tray.`;
      $('#thick-slice-modal').classList.remove('hidden');
      smoothReveal($('#thick-slice-modal .tip-modal-box'));
      return;
    }

    // Exit Parallel Slice Stage cleanly before flight so the user ALWAYS sees the full leftward flight animation!
    if (state.parallelSliceId === sl.id) {
      state.parallelSliceId = null;
      state.parThinPos = null;
      state.parallelPieces = null;
      state.thinAnimInFlight = false;
      stage.classList.remove('parallel-mode', 'mode-block');
      updateSliceRange();
      state.camName = '3D';
      state.yaw = -0.52;
      state.pitch = 0.29;
      state.zoom = 1.0;
      state.pan = [0, 0];
    }

    if (segAnimRaf) cancelAnimationFrame(segAnimRaf);
    state.stowingInFlight = true;
    state.smartMenuSegUid = null;
    state.faceViewMode = null;
    $('#cut-plane-pop').classList.remove('show');
    $('#pop-leader').innerHTML = '';
    syncAllUI();

    const startShift = [...seg.shift];
    const trayWorldVec = viewVecToWorld(-132, 22, 0);
    const remainingSegs = state.boardSegs.filter(s => s !== seg);
    const remStarts = new Map(remainingSegs.map(s => [s.uid, [...s.shift]]));
    const remTargets = computeBalancedTargets(remainingSegs, null);

    const t0 = performance.now();
    const dur = 760;
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur);
      const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      seg.shift = [
        startShift[0] + trayWorldVec[0] * ease,
        startShift[1] + trayWorldVec[1] * ease,
        startShift[2] + trayWorldVec[2] * ease,
      ];
      seg.scale = 1 - 0.74 * ease;
      for (const rs of remainingSegs) {
        const s0 = remStarts.get(rs.uid) || rs.shift;
        const s1 = remTargets.get(rs.uid) || [0, 0, 0];
        rs.shift = [
          s0[0] + (s1[0] - s0[0]) * ease,
          s0[1] + (s1[1] - s0[1]) * ease,
          s0[2] + (s1[2] - s0[2]) * ease,
        ];
      }
      scheduleRender();
      if (p < 1) {
        segAnimRaf = requestAnimationFrame(tick);
      } else {
        segAnimRaf = 0;
        state.stowingInFlight = false;
        sl.stowed = true;
        state.boardSegs = state.boardSegs.filter(s => s !== seg);
        if (state.heldSliceId === sl.id) state.heldSliceId = null;
        state.activeSliceId = null;
        // Advance knife cleanly by 5.0 mm from the newly exposed edge into intact tissue
        const goingUp = sl.lastCutCoord !== undefined && Math.abs(sl.lastCutCoord - sl.hi) < 0.05;
        advanceKnifeAfterCut(goingUp ? sl.hi : sl.lo, !goingUp);
        updateKnifeContour();
        smoothReveal($('#slice-strip'));
        if (onDone) onDone();
        updateStageBanner();
        syncAllUI();
        scheduleRender();
      }
    };
    segAnimRaf = requestAnimationFrame(tick);
  }

  function stowHeldSliceIntoTray(onDone) {
    requestStowSlice(state.heldSliceId, false, onDone);
  }

  // Animated 2-Stage Knife Cut INSIDE Slice View (Parallel Slice Stage):
  // Stage 1 (0 -> 540ms): Gently tilts slightly to show crisp 3D depth separation into 2 distinct wafers!
  // Stage 2 (540 -> 1320ms): The departing 2nd slice glides cleanly out of Slice View to join the main specimen board,
  // while the kept slice glides back to dead-center and settles onto its face!
  let thinAnimRaf = 0;
  function cutParallelSliceThinner() {
    if (state.thinAnimInFlight) return;
    const sl = state.parallelSliceId ? state.slices.find(s => s.id === state.parallelSliceId) : null;
    if (!sl || state.parThinPos === null) return;
    const c = state.parThinPos;
    if (c <= sl.lo + 0.4 || c >= sl.hi - 0.4) return;

    const hiThick = sl.hi - c;
    const loThick = c - sl.lo;
    const keepHi = hiThick >= GRACE_MM;
    const keepLo = loThick >= GRACE_MM;
    if (!keepHi && !keepLo) return;

    const axis = sl.axis;
    const axIdx = axis === 'axial' ? 0 : 1;
    const oldLo = sl.lo, oldHi = sl.hi, oldCutVal = sl.cutVal;

    const buildMid = (lo, hi) => {
      const mid = (lo + hi) * 0.5;
      return {
        mid,
        data: buildCutFaceData(meshes, getActiveDrawList(), getLesionScale(), getPartsOffset(), axis, mid, state.inkHexMap, state.sessionMode === 'assessment') || sl.data,
      };
    };

    const existingSeg = state.boardSegs.find(s => s.sliceId === sl.id);
    let secondSlice = null;

    if (keepHi && keepLo) {
      // Kept slice sl -> upper thinned half [c, oldHi]; departing slice secondSlice -> lower thinned half [oldLo, c] (joins main specimen board!)
      const hiInfo = buildMid(c, oldHi);
      sl.lo = c; sl.hi = oldHi; sl.cutVal = hiInfo.mid;
      sl.thickness = Math.round(hiThick * 10) / 10;
      sl.data = hiInfo.data; sl.thumb = hiInfo.data.makeSliceThumb();
      renderer.uploadSliceTexture(sl.id, sl.data.canvas);
      renderer.uploadCutTexture(sl.data.canvas);

      const loInfo = buildMid(oldLo, c);
      secondSlice = {
        id: 'S' + state.nextSliceNum++,
        axis, cutVal: loInfo.mid, lo: oldLo, hi: c,
        lastCutCoord: c,
        thickness: Math.round(loThick * 10) / 10,
        stowed: false, // Joins the MAIN SPECIMEN BOARD!
        data: loInfo.data, thumb: loInfo.data.makeSliceThumb(),
        ringLines: computePlaneRingLines(axis, loInfo.mid),
      };
      state.slices.push(secondSlice);
      renderer.uploadSliceTexture(secondSlice.id, secondSlice.data.canvas);

      // Place departing secondSlice physically onto the main specimen board (state.boardSegs)!
      if (existingSeg) {
        existingSeg.lo = sl.lo; existingSeg.hi = sl.hi;
        existingSeg.loCap = { sliceId: sl.id, data: sl.data, coord: sl.lo };
        existingSeg.hiCap = { sliceId: sl.id, data: sl.data, coord: sl.hi };
      }
      const newBoardSeg = makeBoardSeg({
        kind: 'slice', axis, lo: secondSlice.lo, hi: secondSlice.hi,
        loCap: { sliceId: secondSlice.id, data: secondSlice.data, coord: secondSlice.lo },
        hiCap: { sliceId: secondSlice.id, data: secondSlice.data, coord: secondSlice.hi },
        sliceId: secondSlice.id, shift: existingSeg ? [...existingSeg.shift] : [0, 0, 0],
      });
      state.boardSegs.push(newBoardSeg);
      // Pre-balance main board targets so secondSlice sits cleanly separated when user returns to main board!
      const balTargets = computeBalancedTargets(state.boardSegs, state.heldSliceId);
      for (const s of state.boardSegs) {
        const tg = balTargets.get(s.uid);
        if (tg) s.shift = [...tg];
      }
    } else {
      // One half was < 1.0 mm paper-thin grace — silently cleared
      const nLo = keepHi ? c : oldLo;
      const nHi = keepHi ? oldHi : c;
      const info = buildMid(nLo, nHi);
      sl.lo = nLo; sl.hi = nHi; sl.cutVal = info.mid;
      sl.thickness = Math.round((nHi - nLo) * 10) / 10;
      sl.data = info.data; sl.thumb = info.data.makeSliceThumb();
      renderer.uploadSliceTexture(sl.id, sl.data.canvas);
      renderer.uploadCutTexture(sl.data.canvas);
      if (existingSeg) {
        existingSeg.lo = nLo; existingSeg.hi = nHi;
        existingSeg.loCap = { sliceId: sl.id, data: sl.data, coord: nLo };
        existingSeg.hiCap = { sliceId: sl.id, data: sl.data, coord: nHi };
      }
      state.parThinPos = null;
      $('#parallel-bar-label').textContent = `Parallel Slice Stage · ${sl.id} (${sl.thickness.toFixed(1)} mm)`;
      syncParallelThinKnife(sl);
      syncAllUI();
      scheduleRender();
      return;
    }

    // Play the 2-stage 3D animation in Slice View: separate cleanly -> departing 2nd slice leaves view to join main specimen board!
    if (thinAnimRaf) cancelAnimationFrame(thinAnimRaf);
    if (camAnimRaf) cancelAnimationFrame(camAnimRaf);
    state.thinAnimInFlight = true;
    state.parThinPos = null;
    syncAllUI();

    const startShift = axIdx === 0 ? [0, state.centre[1] - oldCutVal, 0] : [state.centre[0] - oldCutVal, 0, 0];
    const finalKeepShift = axIdx === 0 ? [0, state.centre[1] - sl.cutVal, 0] : [state.centre[0] - sl.cutVal, 0, 0];
    const keepPivot = axIdx === 0 ? [state.centre[0], sl.cutVal, state.centre[2]] : [sl.cutVal, state.centre[1], state.centre[2]];
    const depPivot = axIdx === 0 ? [state.centre[0], secondSlice.cutVal, state.centre[2]] : [secondSlice.cutVal, state.centre[1], state.centre[2]];

    const yStart = state.yaw, pStart = state.pitch;
    const yTilt = -0.36, pTilt = 0.44; // Crisp 3/4 oblique angle so the 2-wafer depth separation is super clear!
    const yEnd = axIdx === 0 ? 0 : -pi / 2;
    const pEnd = axIdx === 0 ? pi / 2 : 0;

    const t0 = performance.now();
    const dur = 1340;
    const tick = now => {
      const t = Math.min(1, (now - t0) / dur);
      // Camera gently tilts into 3/4 oblique in Stage 1 (0..0.42), holds briefly while departing slice flies out, then settles back flat onto kept slice face!
      if (t < 0.42) {
        const u = t / 0.42;
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        state.yaw = yStart + (yTilt - yStart) * e;
        state.pitch = pStart + (pTilt - pStart) * e;
      } else if (t > 0.68) {
        const u = (t - 0.68) / 0.32;
        const e = 1 - Math.pow(1 - u, 3);
        state.yaw = yTilt + (yEnd - yTilt) * e;
        state.pitch = pTilt + (pEnd - pTilt) * e;
      } else {
        state.yaw = yTilt;
        state.pitch = pTilt;
      }

      // Stage 1 (0..0.44): both wafers separate cleanly along the slice normal (+/- 9 mm)
      const sepT = Math.min(1, t / 0.44);
      const sepE = sepT < 0.5 ? 4 * sepT * sepT * sepT : 1 - Math.pow(-2 * sepT + 2, 3) / 2;
      const sepMm = 9.5 * sepE;

      // Stage 2 (0.44..1.0): departing wafer leaves view downward/right toward the main specimen board while kept wafer centers cleanly!
      const depT = Math.max(0, (t - 0.44) / 0.56);
      const depE = depT < 0.5 ? 4 * depT * depT * depT : 1 - Math.pow(-2 * depT + 2, 3) / 2;

      const keepShift = [
        startShift[0] * (1 - depE) + finalKeepShift[0] * depE + (axIdx === 1 ? sepMm * (1 - depE) : 0),
        startShift[1] * (1 - depE) + finalKeepShift[1] * depE + (axIdx === 0 ? sepMm * (1 - depE) : 0),
        startShift[2],
      ];

      // Compute exit trajectory in current view space (downward & toward main board)
      const exitVec = viewVecToWorld(65, -108, -18);
      const depShift = [
        startShift[0] + (axIdx === 1 ? -sepMm : 0) + exitVec[0] * depE,
        startShift[1] + (axIdx === 0 ? -sepMm : 0) + exitVec[1] * depE,
        startShift[2] + exitVec[2] * depE,
      ];

      state.parallelPieces = [
        {
          id: 'PAR_KEEP_' + sl.id,
          clipMode: 0, clipAxis: axIdx, clipVal: sl.cutVal,
          slabOnly: 1, slabRange: [sl.lo, sl.hi],
          shift: keepShift, scale: 1.0, pivot: keepPivot, alpha: 1.0,
          caps: [
            { sliceId: sl.id, data: sl.data, coord: sl.hi + 0.08, shade: 1.0 },
            { sliceId: sl.id, data: sl.data, coord: sl.lo - 0.08, shade: 0.96 },
          ],
        },
        {
          id: 'PAR_DEPART_' + secondSlice.id,
          clipMode: 0, clipAxis: axIdx, clipVal: secondSlice.cutVal,
          slabOnly: 1, slabRange: [secondSlice.lo, secondSlice.hi],
          shift: depShift, scale: 1 - 0.68 * depE, pivot: depPivot, alpha: Math.max(0, 1 - depE * 1.15),
          caps: [
            { sliceId: secondSlice.id, data: secondSlice.data, coord: secondSlice.hi + 0.08, shade: 1.0 },
            { sliceId: secondSlice.id, data: secondSlice.data, coord: secondSlice.lo - 0.08, shade: 0.94 },
          ],
        },
      ];

      scheduleRender();
      if (t < 1) {
        thinAnimRaf = requestAnimationFrame(tick);
      } else {
        thinAnimRaf = 0;
        state.parallelPieces = null;
        state.thinAnimInFlight = false;
        $('#parallel-bar-label').textContent = `Parallel Slice Stage · ${sl.id} (${sl.thickness.toFixed(1)} mm)`;
        syncParallelThinKnife(sl);
        logEvent('thin_slice', { sliceId: sl.id, cutCoordMm: Number(c.toFixed(1)), newThicknessMm: sl.thickness, boardSliceId: secondSlice.id });
        updateSliceStripUI();
        syncAllUI();
        scheduleRender();
      }
    };
    thinAnimRaf = requestAnimationFrame(tick);
  }

  // ============================================================
  // "Move slices to board" — Animated Reconstructed Separated Board View
  // Pulls all stowed slices out of the left Slice Tray back onto the board with clean separation distance!
  // ============================================================
  let boardAnimRaf = 0;
  function buildReconstructedBoardDescriptor() {
    const stowedAll = state.slices.filter(s => s.stowed);
    if (!stowedAll.length) return null;
    const axis = stowedAll[0].axis;
    const axisIdx = axis === 'axial' ? 0 : 1;

    // Combine current living boardSegs (stumps + kept slices) AND all stowed slices in anatomical order!
    const items = [];
    for (const seg of state.boardSegs) {
      if (seg.axis !== axis) continue;
      const isFinLo = Number.isFinite(seg.lo), isFinHi = Number.isFinite(seg.hi);
      const caps = [];
      if (seg.hiCap && seg.hiCap.data) caps.push({ sliceId: seg.hiCap.sliceId, data: seg.hiCap.data, coord: seg.hiCap.coord + 0.06, shade: 1.0 });
      if (seg.loCap && seg.loCap.data) caps.push({ sliceId: seg.loCap.sliceId, data: seg.loCap.data, coord: seg.loCap.coord - 0.06, shade: 0.95 });
      items.push({
        kind: 'onboard',
        sortKey: isFinLo ? seg.lo : (seg.hi - 40),
        startShift: [...seg.shift],
        clipMode: (isFinLo && isFinHi) ? 0 : (isFinLo ? 1 : -1),
        clipAxis: axisIdx,
        clipVal: isFinLo ? seg.lo : seg.hi,
        slabOnly: (isFinLo && isFinHi) ? 1 : 0,
        slabRange: (isFinLo && isFinHi) ? [seg.lo, seg.hi] : [0, 0],
        pivot: seg.pivot,
        caps,
      });
    }
    const stowedOnAxis = stowedAll.filter(s => s.axis === axis).slice().sort((a, b) => a.lo - b.lo);
    stowedOnAxis.forEach((sl, sIdx) => {
      items.push({
        kind: 'stowed',
        sl,
        sliceOrder: sIdx,
        sortKey: sl.lo,
        clipMode: 0, clipAxis: axisIdx, clipVal: sl.cutVal,
        slabOnly: 1, slabRange: [sl.lo, sl.hi],
        pivot: axis === 'axial' ? [state.centre[0], sl.cutVal, state.centre[2]] : [sl.cutVal, state.centre[1], state.centre[2]],
        caps: [
          { sliceId: sl.id, data: sl.data, coord: sl.hi + 0.06, shade: 1.0 },
          { sliceId: sl.id, data: sl.data, coord: sl.lo - 0.06, shade: 0.94 },
        ],
      });
    });

    items.sort((a, b) => a.sortKey - b.sortKey);
    const M = items.length;
    const sepMm = M <= 5 ? 12 : M <= 8 ? 8.5 : 6.5;
    items.forEach((item, idx) => {
      const offsetCoord = (idx - (M - 1) * 0.5) * sepMm;
      item.targetShift = axisIdx === 0 ? [0, offsetCoord, 0] : [offsetCoord, 0, 0];
    });
    return { ordered: items, sliceCount: stowedOnAxis.length };
  }

  function animateBoardReconstruction(showOnBoard, onDone) {
    if (boardAnimRaf) cancelAnimationFrame(boardAnimRaf);
    const desc = buildReconstructedBoardDescriptor();
    if (!desc) {
      state.boardSlicesActive = false;
      state.boardPieces = null;
      syncAllUI();
      scheduleRender();
      if (onDone) onDone();
      return;
    }

    if (showOnBoard) {
      if (state.parallelSliceId) exitParallelSlice(true);
      if (state.trayFocusMode) setTrayFocusMode(false);
      state.smartMenuSegUid = null;
      state.faceViewMode = null;
      state.boardSlicesActive = true;
    }

    const trayVecs = [];
    for (let i = 0; i < desc.sliceCount; i++) {
      trayVecs.push(viewVecToWorld(-130, 22 - i * 7, 0));
    }

    const t0 = performance.now();
    const dur = showOnBoard ? 1120 : 780;
    const tick = now => {
      const rawP = Math.min(1, (now - t0) / dur);
      const globalEase = rawP < 0.5 ? 4 * rawP * rawP * rawP : 1 - Math.pow(-2 * rawP + 2, 3) / 2;
      const stumpT = showOnBoard ? globalEase : (1 - globalEase);

      state.boardPieces = desc.ordered.map((item, idx) => {
        if (item.kind === 'onboard') {
          const s0 = item.startShift;
          return {
            id: 'BP_STUMP_' + idx,
            clipMode: item.clipMode, clipAxis: item.clipAxis, clipVal: item.clipVal,
            shift: [
              s0[0] + (item.targetShift[0] - s0[0]) * stumpT,
              s0[1] + (item.targetShift[1] - s0[1]) * stumpT,
              s0[2] + (item.targetShift[2] - s0[2]) * stumpT,
            ],
            slabOnly: item.slabOnly, slabRange: item.slabRange,
            scale: 1.0, pivot: item.pivot, alpha: 1.0,
            caps: item.caps,
          };
        }
        const stagSpan = Math.min(0.28, desc.sliceCount * 0.045);
        const delay = desc.sliceCount > 1 ? (item.sliceOrder / (desc.sliceCount - 1)) * stagSpan : 0;
        const localP = Math.max(0, Math.min(1, (rawP - delay) / Math.max(0.15, 1 - stagSpan)));
        const localEase = localP < 0.5 ? 4 * localP * localP * localP : 1 - Math.pow(-2 * localP + 2, 3) / 2;
        const t = showOnBoard ? localEase : (1 - localEase);
        const tv = trayVecs[item.sliceOrder] || trayVecs[0];
        return {
          id: 'BP_SLICE_' + item.sl.id,
          clipMode: 0, clipAxis: item.clipAxis, clipVal: item.clipVal,
          shift: [
            tv[0] * (1 - t) + item.targetShift[0] * t,
            tv[1] * (1 - t) + item.targetShift[1] * t,
            tv[2] * (1 - t) + item.targetShift[2] * t,
          ],
          slabOnly: 1, slabRange: item.slabRange,
          scale: 0.26 + 0.74 * t,
          pivot: item.pivot, alpha: 1.0,
          caps: item.caps,
        };
      });

      scheduleRender();
      if (rawP < 1) {
        boardAnimRaf = requestAnimationFrame(tick);
      } else {
        boardAnimRaf = 0;
        if (!showOnBoard) {
          state.boardSlicesActive = false;
          state.boardPieces = null;
          updateKnifeContour();
        }
        updateStageBanner();
        syncAllUI();
        scheduleRender();
        if (onDone) onDone();
      }
    };
    updateStageBanner();
    syncAllUI();
    boardAnimRaf = requestAnimationFrame(tick);
  }

  function autoBreadSlice8(skipReconAnim = false) {
    if (state.gap > 0 || state.heldSliceId || state.stowingInFlight) return;
    const { head } = getProcedureFlags();
    // 9 single knife planes produce 8 contiguous 5 mm bread-slices (S1..S8) with zero residual slivers!
    const cutPlanes = head
      ? [20, 15, 10, 5, 0, -5, -10, -15, -20]
      : [20, 32, 44, 56, 68, 80, 92, 104, 116];
    const axis = head ? 'axial' : 'sagittal';
    state.sliceAxis = axis;
    state.knifeRoll = axis === 'axial' ? 0 : pi / 2;
    let added = 0;
    for (const c of cutPlanes) {
      const res = commitSingleKnifeCut(c, axis, false, true, true);
      if (res && res.kind === 'slice') added++;
    }
    if (added) {
      const tumSlice = state.slices.find(s => s.data.hasTumour) || state.slices[Math.floor(state.slices.length / 2)];
      if (tumSlice) state.blockSource = tumSlice.id;
      logEvent('auto_bread_slice', { axis, count: state.slices.length });
      if (!skipReconAnim) {
        // Pull all stowed slices cleanly onto the board with separation distance!
        setView('3D');
        animateBoardReconstruction(true);
      }
    }
    syncAllUI();
    scheduleRender();
  }

  // High-resolution Hover Zoom Loupe for serial slices on the visual tray
  const loupe = $('#slice-zoom-loupe');
  const lzCanvas = $('#lz-canvas');
  const lzCtx = lzCanvas.getContext('2d');
  function showSliceZoom(sl, cardEl) {
    if (!sl || !sl.data) return;
    const assessBlind = state.sessionMode === 'assessment' && !state.reviewRevealed;
    $('#lz-title').textContent = `${sl.id} · ${sl.axis === 'axial' ? 'Axial' : 'Sagittal'}`;
    $('#lz-coord').textContent = `${sl.axis === 'axial' ? 'Y' : 'X'} = ${sl.cutVal >= 0 ? '+' : ''}${sl.cutVal.toFixed(1)} mm`;
    lzCtx.fillStyle = '#051014';
    lzCtx.fillRect(0, 0, 240, 240);
    lzCtx.drawImage(sl.data.canvas, 6, 6, 228, 228);
    // Subtle mm calibration badge in bottom-right corner of zoomed cut face
    lzCtx.fillStyle = 'rgba(7,22,26,0.82)';
    lzCtx.fillRect(156, 212, 76, 20);
    lzCtx.fillStyle = '#a8f0d8';
    lzCtx.font = 'bold 10px monospace';
    lzCtx.fillText(`FOV ${Math.round(sl.data.span)} mm`, 162, 226);

    const tags = assessBlind ? sl.data.detectedTags.filter(t => t !== 'Tumour') : sl.data.detectedTags;
    $('#lz-tags').innerHTML = tags.map(t => `<span class="stag${t === 'Tumour' ? ' tum' : ''}">${t}</span>`).join('');

    const stRect = stage.getBoundingClientRect();
    const cRect = cardEl.getBoundingClientRect();
    const topPx = Math.max(52, Math.min(stRect.height - 320, cRect.top - stRect.top - 20));
    loupe.style.top = topPx + 'px';
    loupe.classList.add('show');
  }
  function hideSliceZoom() {
    loupe.classList.remove('show');
  }

  function updateSliceStripUI() {
    const show = !state.preBegin && (state.phase === 'slice' || state.phase === 'block') && !state.trayFocusMode;
    $('#slice-strip').classList.toggle('hidden', !show);
    if (state.trayFocusMode) renderSliceGallery();
    if (!show) return;

    const assessBlind = state.sessionMode === 'assessment' && !state.reviewRevealed;
    // Tray holds stowed slices (plus all cut slices in 03 Block so every slice is one click away!)
    const traySlices = state.phase === 'block' ? state.slices : state.slices.filter(s => s.stowed);
    $('#slice-count').textContent = String(traySlices.length);

    // "Move slices to board" button inside the Slices panel (02 Slice only)
    const boardBtn = $('#btn-slices-to-board');
    if (boardBtn) {
      boardBtn.classList.toggle('hidden', state.phase !== 'slice');
      boardBtn.disabled = traySlices.length === 0 || Boolean(state.heldSliceId) || state.stowingInFlight;
      boardBtn.classList.toggle('active', state.boardSlicesActive);
      boardBtn.textContent = state.boardSlicesActive ? '← Stow slices to tray' : '⇄ Move slices to board';
    }

    const wrap = $('#slice-cards');
    wrap.replaceChildren();

    if (!traySlices.length) {
      wrap.innerHTML = '<div style="color:#8eb4ba;font-size:11.5px;padding:6px 2px">No stowed slices yet — pick up the <b>3D PM40 knife</b> in <b>02 Slice</b>, or use <b>Auto 8-slice</b>.</div>';
      return;
    }

    traySlices.forEach(sl => {
      const sel = state.parallelSliceId === sl.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.sliceId = sl.id;
      card.className = 'scard' + (sel ? ' sel' : '');
      const tags = (assessBlind ? sl.data.detectedTags.filter(t => t !== 'Tumour') : sl.data.detectedTags).slice(0, 4);
      card.innerHTML = `
        <img src="${sl.thumb}" alt="Cross-section ${sl.id}">
        <div class="smeta">
          <div class="sid">${sl.id} · ${sl.axis === 'axial' ? 'Y' : 'X'}=${sl.cutVal >= 0 ? '+' : ''}${sl.cutVal.toFixed(0)}mm</div>
          <div class="stags">${tags.map(t => `<span class="stag${t === 'Tumour' ? ' tum' : ''}">${t}</span>`).join('')}</div>
        </div>
      `;
      card.onmouseenter = () => showSliceZoom(sl, card);
      card.onmouseleave = hideSliceZoom;
      card.onclick = () => {
        hideSliceZoom();
        enterParallelSlice(sl.id, 'B', false);
      };
      wrap.append(card);
    });
  }

  // ============================================================
  // Phase 3: Sequential Specimen A Block Key (A1, A2, A3, A4, A5...)
  // ============================================================
  function nextSequentialBlockKey() {
    let k = 1;
    while (state.blocks.some(b => b.cassette === 'A' + k)) k++;
    return 'A' + k;
  }

  // Floating Checklist Tick + Word Celebration:
  // Spawns a glowing ✓ + checked item label that floats upwards; the label fades away while the ✓ glides straight
  // into the matching G091 checklist row, ticking it and glowing the row for ~1 second!
  function launchChecklistTickCelebrations(newlyFulfilledKeys) {
    if (!newlyFulfilledKeys || !newlyFulfilledKeys.length) return;
    const stRect = stage.getBoundingClientRect();
    const startBaseX = stRect.left + stRect.width * 0.5;
    const startBaseY = stRect.top + stRect.height * 0.46;

    newlyFulfilledKeys.forEach((key, idx) => {
      const row = document.querySelector(`.chk-row[data-chk-key="${key}"]`);
      if (!row) return;
      const boxEl = row.querySelector('.chk-box');
      const labelText = row.dataset.chkLabel || key;
      // Hold row unticked until the flying ✓ arrives!
      row.classList.add('chk-pending-fly');
      if (boxEl) boxEl.textContent = '☐';

      setTimeout(() => {
        const startX = startBaseX - 70;
        const startY = startBaseY + idx * 34;

        // Floating container: glowing ✓ dot + checked word pill
        const wrap = document.createElement('div');
        wrap.className = 'fly-chk-wrap';
        wrap.style.transform = `translate(${startX}px, ${startY}px) scale(0.84)`;
        wrap.style.opacity = '0';

        const dot = document.createElement('span');
        dot.className = 'fly-tick-dot';
        dot.textContent = '✓';

        const word = document.createElement('span');
        word.className = 'fly-tick-word';
        word.textContent = labelText;

        wrap.append(dot, word);
        document.body.append(wrap);

        // Phase 1 (0 -> 500ms): float upwards smoothly with pop-in
        const floatY = startY - 48;
        wrap.animate([
          { transform: `translate(${startX}px, ${startY}px) scale(0.84)`, opacity: 0 },
          { transform: `translate(${startX}px, ${floatY}px) scale(1.04)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${startX}px, ${floatY - 12}px) scale(1.0)`, opacity: 1 },
        ], { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });

        // Phase 2 (500ms): word fades away cleanly while the ✓ dot flies directly to the checklist checkbox!
        setTimeout(() => {
          word.animate([
            { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
            { opacity: 0, transform: 'translateY(-14px)', filter: 'blur(2.5px)' },
          ], { duration: 360, easing: 'ease-out', fill: 'forwards' });

          const curRow = document.querySelector(`.chk-row[data-chk-key="${key}"]`);
          const curBox = curRow ? curRow.querySelector('.chk-box') : null;
          if (!curRow || !curBox) { wrap.remove(); return; }
          curRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          const bRect = curBox.getBoundingClientRect();
          const dRect = dot.getBoundingClientRect();
          const dx = (bRect.left + bRect.width * 0.5) - (dRect.left + dRect.width * 0.5);
          const dy = (bRect.top + bRect.height * 0.5) - (dRect.top + dRect.height * 0.5);

          const flyAnim = dot.animate([
            { transform: 'translate(0px, 0px) scale(1.0)' },
            { transform: `translate(${dx * 0.52}px, ${dy * 0.42 - 26}px) scale(0.95)`, offset: 0.48 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.68)` },
          ], { duration: 540, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });

          flyAnim.onfinish = () => {
            wrap.remove();
            const liveRow = document.querySelector(`.chk-row[data-chk-key="${key}"]`);
            if (liveRow) {
              liveRow.classList.remove('chk-pending-fly');
              const liveBox = liveRow.querySelector('.chk-box');
              if (liveBox) liveBox.textContent = '☑';
              liveRow.classList.remove('chk-just-ticked');
              void liveRow.offsetWidth;
              liveRow.classList.add('chk-just-ticked');
              setTimeout(() => liveRow.classList.remove('chk-just-ticked'), 1120);
            }
          };
        }, 500);
      }, idx * 140);
    });
  }

  function addEnFaceBlock(spec, recordUndo = true, skipCamMove = false, replayEv = null) {
    const existing = state.blocks.find(b => b.enFaceKey === spec.key);
    if (existing) {
      if (!state.replaying) selectBlock(existing.cassette);
      return;
    }
    const prevDone = getFulfilledG091Set();
    const cid = (replayEv && replayEv.cassette) ? replayEv.cassette : nextSequentialBlockKey();
    const cas = CASSETTE_TYPES[(replayEv && replayEv.cassetteType && CASSETTE_TYPES[replayEv.cassetteType]) ? replayEv.cassetteType : state.cassetteKey];
    const rationale = replayEv ? (replayEv.rationale || '') : (state.sessionMode === 'assessment' ? $('#ef-rationale').value.trim() : '');
    const blk = {
      cassette: cid,
      isEnFace: true,
      enFaceKey: spec.key,
      face: 'En-face',
      cassetteType: cas.name,
      sizeMm: [Math.min(18, cas.maxW), Math.min(15, cas.maxH), cas.depth],
      intent: `${spec.label} (${spec.method})`,
      rationale,
      fulfilled: [spec.key],
      thumb: renderEnFaceThumbnail(cid, spec.label, spec.accent),
      analysis: { emptyWarning: false, structures: [spec.label, 'En face'], fulfilled: [spec.key], tumourToMarginContinuous: false },
    };
    if (recordUndo) {
      pushUndo('add ' + cid, () => {
        state.blocks = state.blocks.filter(b => b.cassette !== cid);
        if (state.selectedBlockId === cid) state.selectedBlockId = null;
      }, { undoType: 'add_block', cassette: cid });
    }
    state.blocks.push(blk);
    state.selectedBlockId = cid;
    if (!skipCamMove) {
      [state.yaw, state.pitch] = spec.angle;
      state.camName = '';
    }
    $('#ef-rationale').value = '';
    logEvent('block_enface', { cassette: cid, target: spec.key, cassetteType: cas.id, rationale: rationale || undefined });
    syncAllUI();
    if (recordUndo) {
      const newly = [...getFulfilledG091Set()].filter(k => !prevDone.has(k));
      launchChecklistTickCelebrations(newly);
    }
    scheduleRender();
  }

  function addSliceBlock(recordUndo = true, replayEv = null) {
    const sl = getActiveSlice();
    if (!sl) return;
    const prevDone = getFulfilledG091Set();
    const a = analyzeBlockOnCutFace(sl.data, state.draft.centreUVmm, state.draft.sizeMm, state.draft.rotationDeg, state.inkHexMap);
    const maxOv = state.blocks.reduce((mx, b) => Math.max(mx, computeBlockOverlap(state.draft, b)), 0);
    const cas = CASSETTE_TYPES[(replayEv && replayEv.cassetteType && CASSETTE_TYPES[replayEv.cassetteType]) ? replayEv.cassetteType : state.cassetteKey];

    let intent, rationale = '';
    if (replayEv) {
      intent = replayEv.intent || a.autoIntent;
      rationale = replayEv.rationale || '';
    } else if (state.sessionMode === 'learn') {
      intent = a.autoIntent;
    } else {
      const [, gIntent] = $('#blk-intent').value.split('|');
      intent = gIntent;
      rationale = $('#blk-rationale').value.trim();
    }

    // Sequential Specimen A block key: A1, A2, A3, A4, A5...
    const cid = (replayEv && replayEv.cassette) ? replayEv.cassette : nextSequentialBlockKey();

    const blk = {
      cassette: cid,
      isEnFace: false,
      sliceId: sl.id,
      face: state.draft.face,
      cassetteType: cas.name,
      centreUVmm: state.draft.centreUVmm.map(v => Math.round(v * 10) / 10),
      sizeMm: [...state.draft.sizeMm],
      rotationDeg: state.draft.rotationDeg,
      intent,
      rationale,
      overlapPct: Math.round(maxOv * 100),
      fulfilled: a.fulfilled,
      analysis: a,
      thumb: renderBlockThumbnail(sl.data, state.draft.centreUVmm, state.draft.sizeMm, state.draft.rotationDeg),
    };

    if (recordUndo) {
      pushUndo('add block ' + cid, () => {
        state.blocks = state.blocks.filter(b => b.cassette !== cid);
        if (state.selectedBlockId === cid) state.selectedBlockId = null;
      }, { undoType: 'add_block', cassette: cid });
    }

    state.blocks.push(blk);
    state.selectedBlockId = cid;
    $('#blk-rationale').value = '';
    logEvent('block', {
      cassette: cid, sliceId: sl.id, face: blk.face,
      cassetteType: cas.id,
      centreUVmm: blk.centreUVmm, sizeMm: blk.sizeMm, rotationDeg: blk.rotationDeg,
      intent: blk.intent, rationale: blk.rationale || undefined,
    });
    syncAllUI();
    if (recordUndo) {
      const newly = [...getFulfilledG091Set()].filter(k => !prevDone.has(k));
      launchChecklistTickCelebrations(newly);
    }
    scheduleRender();
  }

  function removeSelectedBlock() {
    if (!state.selectedBlockId) return;
    const idx = state.blocks.findIndex(b => b.cassette === state.selectedBlockId);
    if (idx < 0) return;
    const rem = state.blocks[idx];
    pushUndo('remove ' + rem.cassette, () => {
      state.blocks.splice(idx, 0, rem);
      state.selectedBlockId = rem.cassette;
    }, { undoType: 'remove_block', cassette: rem.cassette });
    state.blocks.splice(idx, 1);
    state.selectedBlockId = state.blocks.length ? state.blocks[state.blocks.length - 1].cassette : null;
    logEvent('remove_block', { cassette: rem.cassette });
    syncAllUI();
    scheduleRender();
  }

  function selectBlock(cid) {
    state.selectedBlockId = cid;
    const blk = state.blocks.find(b => b.cassette === cid);
    if (blk) {
      if (state.phase !== 'block') setPhase('block');
      if (blk.isEnFace) {
        state.blockSource = 'enface';
        if (state.parallelSliceId) exitParallelSlice(true);
        state.activeSliceId = null;
        state.isolatePiece = null;
        const spec = getEnFaceSpecs().find(s => s.key === blk.enFaceKey);
        if (spec) [state.yaw, state.pitch] = spec.angle;
      } else {
        state.blockSource = blk.sliceId;
        enterParallelSlice(blk.sliceId, blk.face.endsWith('-A') ? 'A' : 'B', false);
      }
    }
    syncAllUI();
    scheduleRender();
  }

  function updateBlockUI() {
    const assess = state.sessionMode === 'assessment';
    $('#enface-assess-rationale').classList.toggle('hidden', !assess);

    // Always keep collapsible En-face A1-A4 margin strip in sync
    const wrap = $('#enface-list');
    if (wrap) {
      wrap.replaceChildren();
      getEnFaceSpecs().forEach(sp => {
        const existing = state.blocks.find(b => b.enFaceKey === sp.key);
        const done = Boolean(existing);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ef-btn' + (done ? ' done' : '');
        const badge = done ? `✓ ${existing.cassette}` : `+ ${nextSequentialBlockKey()}`;
        btn.innerHTML = `<div><b>${sp.label}</b><div style="font-size:10.5px;color:var(--muted)">${sp.method}</div></div><span style="font-weight:700;color:${done ? 'var(--ok)' : 'var(--teal-dark)'}">${badge}</span>`;
        btn.onclick = () => addEnFaceBlock(sp, true);
        wrap.append(btn);
      });
    }

    // Sync 03 Block slice picker & no-slices prompt
    const hasSlices = state.slices.length > 0;
    $('#block-no-slices-msg').classList.toggle('hidden', hasSlices);
    $('#block-slice-picker').classList.toggle('hidden', !hasSlices);
    if (hasSlices) {
      $('#blk-slice-count').textContent = String(state.slices.length);
      const pillsWrap = $('#block-slice-pills');
      pillsWrap.replaceChildren();
      const assessBlind = assess && !state.reviewRevealed;
      state.slices.forEach(sl => {
        const b = document.createElement('button');
        b.type = 'button';
        const isAct = state.parallelSliceId === sl.id;
        const hasTum = !assessBlind && sl.data && sl.data.hasTumour;
        b.className = 'blk-slice-pill' + (isAct ? ' active' : '') + (hasTum ? ' has-tum' : '');
        b.textContent = sl.id + (hasTum ? ' •' : '');
        b.title = `${sl.id} (${(sl.thickness || (sl.hi - sl.lo)).toFixed(1)} mm${hasTum ? ' · tumour' : ''})`;
        b.onclick = () => enterParallelSlice(sl.id, 'B', false);
        pillsWrap.append(b);
      });
    }

    const parSl = state.parallelSliceId ? state.slices.find(s => s.id === state.parallelSliceId) : null;
    const showSliceBlockUI = Boolean(!state.preBegin && state.phase === 'block' && parSl && !state.trayFocusMode);
    $('#blocks-slice-controls').classList.toggle('hidden', !showSliceBlockUI);
    $('#slice-block-bar').classList.toggle('hidden', !showSliceBlockUI);
    if (!showSliceBlockUI || !parSl) return;

    const cas = CASSETTE_TYPES[state.cassetteKey];
    state.draft.sizeMm = [cas.defW, cas.defH, cas.depth];
    state.draft.rotationDeg = 0;

    // Learn vs Assessment visibility
    $('#learn-block-card').classList.toggle('hidden', assess);
    $('#assess-block-card').classList.toggle('hidden', !assess);

    const a = analyzeBlockOnCutFace(parSl.data, state.draft.centreUVmm, state.draft.sizeMm, state.draft.rotationDeg, state.inkHexMap);
    const maxOv = state.blocks.reduce((mx, b) => Math.max(mx, computeBlockOverlap(state.draft, b)), 0);

    const nextId = nextSequentialBlockKey();
    if (!assess) {
      const titleText = `Auto-label: ${nextId} · ${a.autoIntent}`;
      const distNote = a.minTumourMarginMm !== null ? ` · Min margin ~${a.minTumourMarginMm} mm (schematic)` : '';
      const structsText = `Contains: ${a.structures.join(', ')}${distNote}`;
      if ($('#learn-auto-title').textContent !== titleText) {
        $('#learn-auto-title').textContent = titleText;
        streamAffectText($('#learn-auto-structs'), structsText, { speed: 46 });
      }
    }
    $('#next-cid').textContent = nextId;

    // Sync big Slice View "+ Add Block" bar state (Idle -> Arm cassette cursor -> Lock position -> Confirm!)
    const bigBtn = $('#btn-sv-add-block');
    const bigTxt = $('#sv-add-block-txt');
    const hintEl = $('#sv-blk-hint');
    const cancelBtn = $('#btn-sv-cancel-block');
    if (!state.blockPlacing) {
      bigBtn.classList.remove('confirm');
      bigTxt.textContent = `+ Add Block (${nextId})`;
      hintEl.classList.add('hidden');
      cancelBtn.classList.add('hidden');
    } else if (!state.blockPosLocked) {
      bigBtn.classList.add('confirm');
      bigTxt.textContent = `✓ Confirm Block (${nextId})`;
      hintEl.textContent = 'Move across slice & click to lock cassette position';
      hintEl.classList.remove('hidden');
      cancelBtn.classList.remove('hidden');
    } else {
      bigBtn.classList.add('confirm');
      bigTxt.textContent = `✓ Confirm Block (${nextId})`;
      hintEl.textContent = 'Position locked — click Confirm (or click slice to move)';
      hintEl.classList.remove('hidden');
      cancelBtn.classList.remove('hidden');
    }

    const warns = [];
    if (state.blockPlacing && a.emptyWarning) warns.push('<div class="callout danger"><b>Empty lumen / void:</b> Cassette covers mostly empty space (no credit under G091).</div>');
    if (state.blockPlacing && maxOv >= 0.35) warns.push(`<div class="callout warn"><b>Overlap warning:</b> ${Math.round(maxOv * 100)}% overlap with an existing block on ${state.draft.face}.</div>`);
    if (state.blockPlacing && !assess && a.anteriorOnly) warns.push('<div class="callout info"><b>G091 distinction:</b> Anterior surface requires breach for involvement (1 mm rule does not apply).</div>');
    $('#blk-warnings').innerHTML = warns.join('');
    $('#btn-del-block').classList.toggle('hidden', !state.selectedBlockId);
  }

  // Persistent Block Tray (Detach button visible ONLY in 03 Block!)
  function updateTrayUI() {
    $('#tray-count').textContent = String(state.blocks.length);
    $('#btn-popout').classList.toggle('hidden', state.preBegin || state.phase !== 'block');
    const wrap = $('#tray-cards');
    if (!state.blocks.length) {
      wrap.innerHTML = '<div class="tray-empty">No blocks sampled yet.</div>';
      syncPopoutTray();
      return;
    }
    wrap.replaceChildren();
    state.blocks.forEach(blk => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'bcard' + (blk.cassette === state.selectedBlockId ? ' sel' : '');
      card.onclick = () => selectBlock(blk.cassette);
      const tags = [`<span class="tag">${blk.cassetteType.split(' ')[0]}</span>`];
      if (blk.analysis.emptyWarning) tags.push('<span class="tag warn">Empty</span>');
      if (blk.overlapPct >= 35) tags.push(`<span class="tag warn">${blk.overlapPct}% overlap</span>`);
      if (blk.isEnFace) tags.push('<span class="tag ok">En face</span>');
      else if (blk.analysis.tumourToMarginContinuous && (state.sessionMode === 'learn' || state.reviewRevealed)) tags.push('<span class="tag ok">Tumour–margin</span>');
      card.innerHTML = `
        <img src="${blk.thumb}" alt="Cassette ${blk.cassette}">
        <div class="bcard-meta">
          <div><span class="cid">${blk.cassette}</span> · ${blk.face} · ${blk.sizeMm[0]}×${blk.sizeMm[1]}mm</div>
          <div class="sub" title="${blk.intent}">${blk.intent}</div>
          <div class="tags">${tags.join('')}</div>
        </div>
      `;
      wrap.append(card);
      if (blk.cassette === state.selectedBlockId) smoothReveal(card);
    });
    syncPopoutTray();
  }

  function openPopoutTray() {
    try {
      const w = window.open('', 'SpecimenBlockTray', 'width=460,height=640');
      if (!w) { alert('Pop-up blocked — using the docked in-page block tray.'); return; }
      state.popoutWin = w;
      w.document.title = 'Virtual Dissector · Block Tray';
      w.document.body.style.cssText = 'margin:0;background:#0c2026;color:#e6f5f4;font:13px/1.45 -apple-system,Arial,sans-serif;padding:14px';
      w.selectFromPopout = cid => selectBlock(cid);
      syncPopoutTray();
    } catch {
      alert('Detachable window unavailable — using the docked in-page block tray.');
    }
  }

  function syncPopoutTray() {
    const w = state.popoutWin;
    if (!w || w.closed) { state.popoutWin = null; return; }
    w.document.body.innerHTML = `
      <h3 style="margin:0 0 8px;color:#a8f0d8">Block Tray (${state.blocks.length}) · RCPath G091</h3>
      ${state.blocks.length ? state.blocks.map(b => `
        <div onclick="window.selectFromPopout('${b.cassette}')" style="display:flex;gap:10px;padding:8px;margin-bottom:8px;border-radius:8px;cursor:pointer;background:${b.cassette === state.selectedBlockId ? '#1a424d' : '#132f37'};border:1.5px solid ${b.cassette === state.selectedBlockId ? '#a8f0d8' : '#2a515b'}">
          <img src="${b.thumb}" style="width:62px;height:62px;border-radius:6px;border:1px solid #ffffff33">
          <div><b style="color:#a8f0d8">${b.cassette}</b> · ${b.face} (${b.cassetteType})<br><span>${b.intent}</span></div>
        </div>
      `).join('') : '<div style="color:#8db0b5">No blocks placed yet.</div>'}
    `;
  }

  // ============================================================
  // Dataset-Verified Live Checklist (Right Rail — Ink & Block!)
  // ============================================================
  function getFulfilledG091Set() {
    const s = new Set();
    let tumBlocks = 0;
    for (const blk of state.blocks) {
      if (blk.analysis && blk.analysis.hasTumour) tumBlocks++;
      if (blk.fulfilled) blk.fulfilled.forEach(k => {
        if (k !== 'F_rep') s.add(k);
      });
    }
    const { targetBlocks } = getTumourStagingInfo();
    if (tumBlocks >= targetBlocks) s.add('F_rep');
    return s;
  }

  function renderChecklist() {
    const body = $('#chk-body');
    const { head, classic } = getProcedureFlags();

    if (state.phase === 'ink') {
      $('#chk-title span').textContent = 'G091 Ink Checklist';
      const doneCount = SURFACE_REGIONS.filter(r => state.inkHexMap[r.id] && state.inkHexMap[r.id].toLowerCase() === state.sopColors[r.id].hex.toLowerCase()).length;
      $('#chk-prog').textContent = head ? `${doneCount}/5` : 'N/A';
      if (!head) {
        body.innerHTML = '<div class="chk-row na">Head-margin ink scheme N/A for distal pancreatectomy.</div>';
        return;
      }
      body.innerHTML = SURFACE_REGIONS.map(r => {
        const cur = state.inkHexMap[r.id];
        const expected = state.sopColors[r.id].hex;
        const matched = Boolean(cur && cur.toLowerCase() === expected.toLowerCase());
        const wrong = Boolean(cur && !matched);
        return `<div class="chk-row${matched ? ' done' : ''}">
          <span class="chk-box">${matched ? '☑' : (wrong ? '⚠' : '☐')}</span>
          <span class="chk-dot" style="background:${cur || expected}"></span>
          <span><b>${r.short}</b> — ${r.label}${wrong ? ' (wrong colour)' : ''}</span>
        </div>`;
      }).join('') + '<p class="help">CBD margin stays un-inked (sampled en face as A2).</p>';
      return;
    }

    // Slice & Block phase: Live RCPath G091 Block Sampling Checklist
    // G091 rule: F7-F10 (Tumour + structure) apply ONLY where tumour approaches/involves that structure;
    // G1-G4 (Background ampulla, CBD, pancreas, MPD) are STILL sampled separately to confirm/exclude primary origin!
    $('#chk-title span').textContent = 'G091 Block Checklist';
    const done = getFulfilledG091Set();
    const tumInfo = getTumourStagingInfo();
    const reach = getTumourStructureReach();
    const tumBlkCnt = state.blocks.filter(b => b.analysis && b.analysis.hasTumour).length;
    const sections = [
      {
        title: '1. Transection Margins (En face)',
        rows: [
          { key: 'A1_neck', code: 'A1', label: 'Pancreatic neck margin', na: state.mode === 3 },
          { key: 'A2_cbd', code: 'A2', label: 'Common bile duct margin', na: !head },
          { key: 'A3_prox', code: 'A3', label: classic ? 'Proximal gastric margin' : 'Proximal duodenal margin', na: !head },
          { key: 'A4_dist', code: 'A4', label: 'Distal jejunal / bowel margin', na: !head },
        ],
      },
      {
        title: '2. Circumferential Margins & Anterior',
        rows: [
          { key: 'B_sma', code: 'B', label: 'SMA margin (<1 mm rule)', na: !head },
          { key: 'C_smv', code: 'C', label: 'SMV groove (<1 mm rule)', na: !head },
          { key: 'D_post', code: 'D', label: 'Posterior margin (<1 mm rule)', na: !head },
          { key: 'E_ant', code: 'E', label: 'Anterior surface (breach only)', na: !head },
        ],
      },
      {
        title: `3. Tumour & Adjacent (${state.tumourSizeMm} mm · ${tumInfo.stage})`,
        rows: [
          { key: 'F_rep', code: 'F1–4', label: `Extensive tumour blocks (${tumBlkCnt}/${tumInfo.targetBlocks})` },
          { key: 'F_panc', code: 'F5', label: 'Tumour + adjacent pancreas' },
          { key: 'F_duod', code: 'F7', label: 'Tumour + duodenal wall', na: !head || !reach.duod, naReason: head && !reach.duod ? 'N/A · distant' : 'N/A' },
          { key: 'F_amp', code: 'F8', label: 'Tumour + ampulla', na: !head || !reach.amp, naReason: head && !reach.amp ? 'N/A · distant' : 'N/A' },
          { key: 'F_cbd', code: 'F9', label: 'Tumour + CBD', na: !head || !reach.cbd, naReason: head && !reach.cbd ? 'N/A · distant' : 'N/A' },
          { key: 'F_mpd', code: 'F10', label: 'Tumour + main pancreatic duct', na: !reach.mpd, naReason: !reach.mpd ? 'N/A · distant' : 'N/A' },
        ],
      },
      {
        title: '4. Background & Structures (Confirm Origin)',
        rows: [
          { key: 'G_amp', code: 'G1', label: 'Ampulla of Vater', na: !head },
          { key: 'G_cbd', code: 'G2', label: 'Common bile duct', na: !head },
          { key: 'G_bg', code: 'G3', label: 'Background pancreas' },
          { key: 'G_mpd', code: 'G4', label: 'Main pancreatic duct' },
        ],
      },
    ];

    let appTotal = 0, appDone = 0;
    let html = '';
    sections.forEach(sec => {
      html += `<div class="chk-sec"><div class="chk-sec-title">${sec.title}</div>`;
      sec.rows.forEach(r => {
        if (!r.na) { appTotal++; if (done.has(r.key)) appDone++; }
        const ok = !r.na && done.has(r.key);
        const naTag = r.na ? ` (${r.naReason || 'N/A'})` : '';
        html += `<div class="chk-row${ok ? ' done' : ''}${r.na ? ' na' : ''}" data-chk-key="${r.key}" data-chk-label="${r.label}">
          <span class="chk-box">${r.na ? '—' : (ok ? '☑' : '☐')}</span>
          <span class="chk-code">${r.code}</span>
          <span>${r.label}${naTag}</span>
        </div>`;
      });
      html += '</div>';
    });
    html += '<p class="help" style="margin-top:6px"><b>RCPath G091:</b> F7–F10 apply only where tumour approaches/involves that structure; G1–G4 are still sampled separately to confirm primary site &amp; precursors.</p>';
    $('#chk-prog').textContent = `${appDone}/${appTotal}`;
    body.innerHTML = html;
  }

  // ============================================================
  // G091 Formative Review Modal & Deterministic Replay
  // ============================================================
  function openReviewModal() {
    state.reviewRevealed = true;
    refreshAllSliceTextures();
    syncAllUI();
    scheduleRender();

    const { head } = getProcedureFlags();
    const done = getFulfilledG091Set();
    const inkedCount = Object.keys(state.inkHexMap).length;
    const efKeys = getEnFaceSpecs().map(s => s.key);
    const efDone = efKeys.filter(k => done.has(k)).length;
    const circDone = ['B_sma', 'C_smv', 'D_post', 'E_ant'].filter(k => done.has(k)).length;
    const tumDone = ['F_rep', 'F_panc', 'F_duod', 'F_amp', 'F_cbd', 'F_mpd'].filter(k => done.has(k)).length;
    const bgDone = ['G_amp', 'G_cbd', 'G_bg', 'G_mpd'].filter(k => done.has(k)).length;

    const cards = [
      {
        h: '1. Surface Inking (Local SOP)',
        st: !head ? 'na' : inkedCount === 5 ? 'achieved' : inkedCount >= 3 ? 'review' : 'missed',
        txt: !head ? 'Not applicable to distal specimen.' : `${inkedCount}/5 head surfaces inked (SMA Red, SMV Blue, Transection Green, Anterior Yellow, Posterior Black).`,
      },
      {
        h: '2. Serial Slicing (G091 §4)',
        st: state.slices.length >= 4 ? 'achieved' : state.slices.length >= 1 ? 'review' : 'missed',
        txt: `${state.slices.length} sequential ${state.sliceAxis} slice(s) committed. RCPath G091 recommends 8–10 numbered axial slices perpendicular to duodenum.`,
      },
      {
        h: '3. Transection Margins (A1–A4)',
        st: efDone === efKeys.length ? 'achieved' : efDone > 0 ? 'review' : 'missed',
        txt: `${efDone}/${efKeys.length} applicable en-face transection margins submitted.`,
      },
      {
        h: '4. Circumferential & Anterior (B–E)',
        st: !head ? 'na' : circDone >= 3 ? 'achieved' : circDone >= 1 ? 'review' : 'missed',
        txt: !head ? 'N/A for distal resection.' : `${circDone}/4 perpendicular margin groups sampled (B SMA, C SMV, D Posterior, E Anterior).`,
      },
      {
        h: '5. Tumour & Background (F & G)',
        st: tumDone >= 2 && bgDone >= 1 ? 'achieved' : (tumDone + bgDone > 0 ? 'review' : 'missed'),
        txt: `${tumDone} tumour relationship item(s) and ${bgDone} background structure item(s) fulfilled across ${state.blocks.length} cassette(s).`,
      },
    ];
    const lbl = { achieved: 'Achieved', missed: 'Missed', review: 'In progress', na: 'N/A' };
    const revGrid = $('#review-summary-grid');
    revGrid.replaceChildren();
    cards.forEach((c, idx) => {
      const card = document.createElement('div');
      card.className = 'rev-card ansc-card-in';
      card.style.animationDelay = (80 + idx * 75) + 'ms';
      card.innerHTML = `<div class="row" style="margin-bottom:4px"><h3 style="margin:0">${c.h}</h3><span class="r-pill ${c.st}">${lbl[c.st]}</span></div><p class="help" style="margin:0"></p>`;
      revGrid.append(card);
      setTimeout(() => streamAffectText(card.querySelector('p'), c.txt, { speed: 44 }), 100 + idx * 80);
    });

    updateLogUI();
    $('#review-modal').classList.remove('hidden');
    smoothReveal($('#review-modal .modal-box'));
    logEvent('open_review', { slices: state.slices.length, blocks: state.blocks.length });
  }

  function updateLogUI() {
    $('#log-box').textContent = JSON.stringify(state.events, null, 2);
  }

  function setReplayStatusText(msg) {
    $('#replay-status').textContent = msg;
    if ($('#rh-status')) $('#rh-status').textContent = msg;
  }

  function setReplayPlayLabels(paused) {
    const lbl = paused ? '▶ Resume' : '⏸ Pause';
    $('#btn-replay-play').textContent = lbl;
    if ($('#rh-play')) $('#rh-play').textContent = lbl;
  }

  function applyReplayEvent(ev) {
    const exitParQuiet = () => {
      if (state.parallelSliceId) {
        state.parallelSliceId = null;
        state.parThinPos = null;
        state.parallelPieces = null;
        state.thinAnimInFlight = false;
        stage.classList.remove('parallel-mode', 'mode-block');
      }
    };

    if (ev.action === 'ink') {
      exitParQuiet();
      state.phase = 'ink';
      document.body.classList.add('phase-ink');
      document.body.classList.remove('phase-block');
      const r = SURFACE_REGIONS.find(x => x.key === ev.surface);
      if (r) paintRegion(r.id, ev.colourHex, false);
    } else if (ev.action === 'ink_auto_all') {
      exitParQuiet();
      state.phase = 'ink';
      document.body.classList.add('phase-ink');
      document.body.classList.remove('phase-block');
      SURFACE_REGIONS.forEach(r => { state.inkHexMap[r.id] = state.sopColors[r.id].hex; });
      refreshAllSliceTextures();
    } else if (ev.action === 'ink_clear') {
      state.inkHexMap = {};
      refreshAllSliceTextures();
    } else if (ev.action === 'cassette_change') {
      if (ev.cassetteType && CASSETTE_TYPES[ev.cassetteType]) {
        state.cassetteKey = ev.cassetteType;
        $('#sel-cassette').value = ev.cassetteType;
      }
    } else if (ev.action === 'knife_cut_first' || ev.action === 'slice') {
      exitParQuiet();
      state.phase = 'slice';
      document.body.classList.remove('phase-ink', 'phase-block');
      state.gap = 0;
      commitSingleKnifeCut(ev.coordMm, ev.axis, false, true, true);
      // Visually balance cut stumps so the split is visible on the 3D board during replay!
      const bal = computeBalancedTargets(state.boardSegs, null);
      for (const s of state.boardSegs) { const t = bal.get(s.uid); if (t) s.shift = [...t]; }
    } else if (ev.action === 'thin_slice') {
      const sl = state.slices.find(s => s.id === ev.sliceId);
      if (sl && ev.cutCoordMm !== undefined) {
        const c = ev.cutCoordMm;
        const oldLo = sl.lo, oldHi = sl.hi, axis = sl.axis;
        if (c > oldLo + 0.4 && c < oldHi - 0.4) {
          const buildMid = (lo, hi) => {
            const mid = (lo + hi) * 0.5;
            return { mid, data: buildCutFaceData(meshes, getActiveDrawList(), getLesionScale(), getPartsOffset(), axis, mid, state.inkHexMap, state.sessionMode === 'assessment') || sl.data };
          };
          const hiInfo = buildMid(c, oldHi);
          sl.lo = c; sl.hi = oldHi; sl.cutVal = hiInfo.mid;
          sl.thickness = Math.round((oldHi - c) * 10) / 10;
          sl.data = hiInfo.data; sl.thumb = hiInfo.data.makeSliceThumb();
          renderer.uploadSliceTexture(sl.id, sl.data.canvas);
          const loInfo = buildMid(oldLo, c);
          const sec = {
            id: ev.boardSliceId || ('S' + state.nextSliceNum++),
            axis, cutVal: loInfo.mid, lo: oldLo, hi: c, lastCutCoord: c,
            thickness: Math.round((c - oldLo) * 10) / 10, stowed: true,
            data: loInfo.data, thumb: loInfo.data.makeSliceThumb(),
            ringLines: computePlaneRingLines(axis, loInfo.mid),
          };
          if (ev.boardSliceId) {
            const num = parseInt(String(ev.boardSliceId).replace(/\D+/g, ''), 10);
            if (num >= state.nextSliceNum) state.nextSliceNum = num + 1;
          }
          state.slices.push(sec);
          renderer.uploadSliceTexture(sec.id, sec.data.canvas);
        }
      }
    } else if (ev.action === 'auto_bread_slice') {
      exitParQuiet();
      state.phase = 'slice';
      document.body.classList.remove('phase-ink', 'phase-block');
      state.gap = 0;
      if (!state.slices.length) autoBreadSlice8(true);
      const bal = computeBalancedTargets(state.boardSegs, null);
      for (const s of state.boardSegs) { const t = bal.get(s.uid); if (t) s.shift = [...t]; }
    } else if (ev.action === 'block_enface') {
      exitParQuiet();
      state.phase = 'slice';
      document.body.classList.remove('phase-ink', 'phase-block');
      const sp = getEnFaceSpecs().find(s => s.key === ev.target);
      if (sp) addEnFaceBlock(sp, false, false, ev);
    } else if (ev.action === 'block') {
      const sl = state.slices.find(s => s.id === ev.sliceId);
      if (sl) {
        state.phase = 'block';
        document.body.classList.remove('phase-ink');
        document.body.classList.add('phase-block');
        if (ev.cassetteType && CASSETTE_TYPES[ev.cassetteType]) state.cassetteKey = ev.cassetteType;
        // Enter Slice View FIRST so enterParallelSlice does NOT overwrite the recorded centreUVmm & sizeMm!
        enterParallelSlice(sl.id, ev.face && ev.face.endsWith('-A') ? 'A' : 'B', false);
        state.blockSource = sl.id;
        state.draft.sliceId = sl.id;
        state.draft.face = ev.face || `${sl.id}-B`;
        state.draft.centreUVmm = Array.isArray(ev.centreUVmm) ? [...ev.centreUVmm] : state.draft.centreUVmm;
        state.draft.sizeMm = Array.isArray(ev.sizeMm) ? [...ev.sizeMm] : state.draft.sizeMm;
        state.draft.rotationDeg = ev.rotationDeg || 0;
        addSliceBlock(false, ev);
      }
    } else if (ev.action === 'remove_block') {
      state.blocks = state.blocks.filter(b => b.cassette !== ev.cassette);
    } else if (ev.action === 'undo') {
      if (ev.undoType === 'add_block' && ev.cassette) {
        state.blocks = state.blocks.filter(b => b.cassette !== ev.cassette);
      } else if (ev.undoType === 'ink' && ev.regionId) {
        if (ev.prevHex) state.inkHexMap[ev.regionId] = ev.prevHex;
        else delete state.inkHexMap[ev.regionId];
        refreshAllSliceTextures();
      } else if (ev.undoType === 'slice') {
        state.slices = state.slices.filter(s => !(s.axis === ev.axis && Math.abs(s.cutVal - ev.cutVal) < 0.1));
      }
    }
    syncAllUI();
    scheduleRender();
  }

  function stopReplayToReview() {
    if (state.replayTimer) { clearInterval(state.replayTimer); state.replayTimer = null; }
    state.replaying = false;
    $('#replay-hud').classList.add('hidden');
    $('#btn-replay-play').textContent = '▶ Replay attempt';
    $('#review-modal').classList.remove('hidden');
  }

  function startReplay(singleStep) {
    const actionable = state.events.filter(e => [
      'ink', 'ink_auto_all', 'ink_clear', 'lock_ink', 'cassette_change',
      'knife_cut_first', 'slice', 'thin_slice', 'auto_bread_slice',
      'block_enface', 'block', 'remove_block', 'undo',
    ].includes(e.action));
    if (!actionable.length) { setReplayStatusText('No actions recorded yet.'); return; }

    // Dismiss review modal to a floating Replay HUD so you can watch the 3D specimen replay live!
    $('#review-modal').classList.add('hidden');
    $('#replay-hud').classList.remove('hidden');

    if (!state.replaying) {
      if (segAnimRaf) { cancelAnimationFrame(segAnimRaf); segAnimRaf = 0; }
      if (boardAnimRaf) { cancelAnimationFrame(boardAnimRaf); boardAnimRaf = 0; }
      if (thinAnimRaf) { cancelAnimationFrame(thinAnimRaf); thinAnimRaf = 0; }
      if (waferAnimRaf) { cancelAnimationFrame(waferAnimRaf); waferAnimRaf = 0; }
      state.replaying = true;
      state.replayIdx = 0;
      state.inkHexMap = {};
      state.gap = 0; $('#gap').value = '0'; $('#amount').value = '0%';
      state.boardSegs = [];
      state.nextSegId = 1;
      state.nextSliceNum = 1;
      state.openCuts = [];
      state.lastCutCoord = null;
      state.faceViewMode = null;
      state.faceRefCoord = null;
      state.heldSliceId = null;
      state.parallelSliceId = null;
      state.parThinPos = null;
      state.parallelPieces = null;
      state.thinAnimInFlight = false;
      state.boardSlicesActive = false;
      state.boardPieces = null;
      state.stowingInFlight = false;
      state.flyingSlab = null;
      state.flyingWafer = null;
      state.trayFocusMode = false;
      state.slices = [];
      state.activeSliceId = null;
      state.isolatePiece = null;
      state.blocks = [];
      state.groupCounters = {};
      state.selectedBlockId = null;
      state.blockSource = 'enface';
      state.blockPlacing = false;
      state.blockPosLocked = false;
      stage.classList.remove('parallel-mode', 'tray-focus-mode', 'mode-knife', 'mode-block');
      renderer.clearSliceTextures();
      setView('3D', true);
      syncAllUI();
      scheduleRender();
    }

    const runOne = () => {
      if (state.replayIdx >= actionable.length) {
        clearInterval(state.replayTimer); state.replayTimer = null; state.replaying = false;
        $('#btn-replay-play').textContent = '▶ Replay attempt';
        if ($('#rh-play')) $('#rh-play').textContent = '↺ Replay again';
        setReplayStatusText(`Replay complete (${actionable.length}/${actionable.length} actions).`);
        return;
      }
      const ev = actionable[state.replayIdx++];
      const extra = ev.cassette || ev.sliceId || ev.surface || '';
      setReplayStatusText(`Replaying ${state.replayIdx}/${actionable.length}: ${ev.action}${extra ? ' · ' + extra : ''}`);
      try {
        applyReplayEvent(ev);
      } catch (err) {
        console.error('Replay step failed:', ev, err);
      }
    };

    if (singleStep) {
      clearInterval(state.replayTimer); state.replayTimer = null;
      setReplayPlayLabels(true);
      runOne();
      return;
    }
    if (state.replayTimer) {
      clearInterval(state.replayTimer); state.replayTimer = null;
      setReplayPlayLabels(true);
      return;
    }
    setReplayPlayLabels(false);
    runOne();
    if (state.replaying) state.replayTimer = setInterval(runOne, 800);
  }

  // Master UI Sync
  function syncAllUI() {
    const assess = state.sessionMode === 'assessment';
    $('#mode-learn').setAttribute('aria-pressed', String(!assess));
    $('#mode-assess').setAttribute('aria-pressed', String(assess));
    $('#site-wrap').classList.toggle('hidden', assess && !state.reviewRevealed);
    $('#setup-toggles').classList.toggle('hidden', assess && !state.reviewRevealed);
    $('#assess-notice').classList.toggle('hidden', !assess || state.reviewRevealed);

    // Orientation Landmarks dropdown on stage
    $('#landmarks-hidden-msg').classList.toggle('hidden', !assess || state.reviewRevealed);
    $('#landmarks-body').classList.toggle('hidden', assess && !state.reviewRevealed);
    $('#marks').disabled = assess && !state.reviewRevealed;

    // 3-Step Workflow tabs (01 Ink → 02 Slice → 03 Block)
    ['ink', 'slice', 'block'].forEach(p => {
      const btn = $('#tab-' + p);
      if (btn) btn.setAttribute('aria-selected', String(state.phase === p));
      const pan = $('#panel-' + p);
      if (pan) pan.classList.toggle('hidden', state.phase !== p);
    });

    // Slice controls + Physical 3D PM40 Knife & Hybrid Plane HUD (NO slider!)
    const sepBlocked = state.gap > 0;
    $('#slice-sep-block').classList.toggle('hidden', !sepBlocked);
    $('#slice-controls').classList.toggle('hidden', sepBlocked);
    const heldSl = state.heldSliceId ? state.slices.find(s => s.id === state.heldSliceId) : null;
    const parSl = state.parallelSliceId ? state.slices.find(s => s.id === state.parallelSliceId) : null;
    const focusSl = parSl || heldSl;

    const showKnifeTools = !state.preBegin && state.phase === 'slice' && !sepBlocked && !state.trayFocusMode;
    $('#knife-rest-note').classList.toggle('hidden', state.knifeHeld);
    $('#knife-active-controls').classList.toggle('hidden', !state.knifeHeld);

    const showKnifeHud = showKnifeTools && state.knifeHeld;
    $('#knife-hud').classList.toggle('hidden', !showKnifeHud);
    if (showKnifeHud) {
      $('#kh-plane-seg').classList.toggle('hidden', Boolean(parSl));
      $('#kh-axial').setAttribute('aria-pressed', String(state.sliceAxis === 'axial'));
      $('#kh-sagittal').setAttribute('aria-pressed', String(state.sliceAxis === 'sagittal'));
      $('#kh-hint').innerHTML = parSl
        ? 'Move across slice &amp; <b>Click</b> to thin'
        : 'Move &amp; <b>Click</b> to cut · Right-click or <b>R</b> to flip';
    }

    if (state.knifeHeld) {
      $('#klc-plane-lbl').textContent = parSl
        ? `Thin-Cut · ${parSl.id}`
        : (state.sliceAxis === 'axial' ? 'Axial · ⊥ Duodenum' : 'Sagittal · Body/Tail');
      $('#klc-hint').innerHTML = parSl
        ? 'Move the 3D blade across the slice and <b>click</b> to cut thinner. Press <b>Esc</b> or click the cradle to set down.'
        : (heldSl
            ? `Move <b>${heldSl.id}</b> to tray (or keep on board) to unlock your next cut.`
            : 'Move the 3D blade across the specimen and <b>click</b> to slice. <b>Right-click</b> or <b>R</b> to rotate 90° · Drag to orbit.');
      $('#btn-flip-plane-rail').classList.toggle('hidden', Boolean(parSl));
    }
    $('#btn-auto-bread').disabled = Boolean(parSl || heldSl || state.stowingInFlight);

    const showSub = Boolean(focusSl && !state.stowingInFlight);
    const wasInspectHidden = $('#slice-inspect-box').classList.contains('hidden');
    $('#slice-inspect-box').classList.toggle('hidden', !showSub);
    if (showSub && focusSl) {
      $('#active-slice-title').textContent = parSl
        ? `Parallel Slice · ${parSl.id}`
        : `Cut ready · ${focusSl.id}`;
      const canStow = Boolean(heldSl && (!parSl || parSl.id === heldSl.id));
      $('#btn-stow-slice').classList.toggle('hidden', !canStow);
      $('#inspect-sub-hint').innerHTML = parSl
        ? (canStow
            ? `Inspecting <b>${parSl.id}</b> in the parallel slice stage. Click <b>Move to tray</b> to animate stowing it, or return to the cut plane.`
            : `Inspecting stowed <b>${parSl.id}</b> in the parallel slice stage — Face A &amp; Face B are 100% unobstructed.`)
        : `<b>${focusSl.id}</b> is held on the cut plane. Choose <b>Inspect</b> or <b>Move to tray</b> on the cut plane to unlock the next serial cut.`;
      if (wasInspectHidden) smoothReveal($('#slice-inspect-box'));
    }
    if (parSl) {
      const isHeldHere = Boolean(heldSl && heldSl.id === parSl.id);
      $('#btn-parallel-stow').classList.toggle('hidden', !isHeldHere || state.phase !== 'slice');
      const toBlkBtn = $('#btn-parallel-to-block');
      if (toBlkBtn) toBlkBtn.classList.toggle('hidden', state.phase !== 'slice');
      $('#btn-exit-parallel').textContent = (isHeldHere && state.phase === 'slice') ? '← Back to cut' : '← Exit slice view';
    }

    syncInkUI();
    updateSliceStripUI();
    updateBlockUI();
    updateTrayUI();
    renderChecklist();
    updateLogUI();
  }

  // ============================================================
  // Event Wiring
  // ============================================================
  for (const name of Object.keys(VIEWS)) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = name; b.setAttribute('aria-pressed', 'false');
    b.onclick = () => setView(name);
    $('#cam-nav').append(b);
  }

  document.querySelectorAll('.dot-expand-btn').forEach(b => b.onclick = () => setPhase(b.dataset.phase));

  // Floating Stage Dropdowns: Specimen Setup & Orientation Landmarks (smooth gentle entrance!)
  $('#btn-toggle-setup').onclick = () => {
    const body = $('#setup-body');
    const open = body.classList.contains('hidden');
    body.classList.toggle('hidden', !open);
    $('#btn-toggle-setup').setAttribute('aria-expanded', String(open));
    if (open) {
      smoothReveal(body);
      $('#landmarks-panel').classList.add('hidden');
      $('#btn-toggle-landmarks').setAttribute('aria-expanded', 'false');
    }
  };
  $('#btn-toggle-landmarks').onclick = () => {
    const panel = $('#landmarks-panel');
    const open = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    $('#btn-toggle-landmarks').setAttribute('aria-expanded', String(open));
    if (open) {
      smoothReveal(panel);
      $('#setup-body').classList.add('hidden');
      $('#btn-toggle-setup').setAttribute('aria-expanded', 'false');
    }
  };

  // Slice Tray Main View & Top-Right Reconstructed 3D PiP toggles
  $('#btn-tray-focus').onclick = () => {
    if (state.heldSliceId) stowHeldSliceIntoTray(() => setTrayFocusMode(true));
    else setTrayFocusMode(!state.trayFocusMode);
  };
  $('#btn-pip-restore').onclick = () => {
    setTrayFocusMode(false);
    syncAllUI();
  };

  // Interactive hover anatomical labels inside Tray View's clicked-slice inspector (#sgi-canvas)
  const sgiWrap = $('#sgi-wrap');
  const sgiTag = $('#sgi-hover-tag');
  sgiWrap.addEventListener('pointermove', e => {
    const sl = state.slices.find(s => s.id === state.traySelectedSliceId);
    if (!sl || !sl.data) { sgiTag.style.display = 'none'; return; }
    if (state.sessionMode === 'assessment' && !state.reviewRevealed) { sgiTag.style.display = 'none'; return; }
    const rect = sgiWrap.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const u = sl.data.uMin + ((x - 4) / 228) * sl.data.span;
    const v = sl.data.vMin + ((y - 4) / 228) * sl.data.span;
    const info = describeSlicePoint(sl.data, u, v, state.inkHexMap);
    if (info) {
      sgiTag.style.display = 'block';
      sgiTag.style.left = Math.min(rect.width - 140, Math.max(4, x)) + 'px';
      sgiTag.style.top = Math.max(30, y) + 'px';
      sgiTag.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${info.color};margin-right:5px"></span>${info.label}`;
      $('#sgi-live').innerHTML = `<span class="sgi-leg-dot" style="background:${info.color}"></span><b>${info.label}</b><span style="color:#9ac2c6">· ${info.detail}</span>`;
    } else {
      sgiTag.style.display = 'none';
      $('#sgi-live').textContent = 'Hover across the slice cross-section to label structures & inked margins';
    }
  });
  sgiWrap.addEventListener('pointerleave', () => { sgiTag.style.display = 'none'; });

  // Welcome to Virtual Lab intro modal (grays background while user ticks an option)
  document.querySelectorAll('.wlc-opt').forEach(opt => {
    opt.onclick = () => {
      state.onboardingChoice = opt.dataset.choice;
      document.querySelectorAll('.wlc-opt').forEach(o => o.setAttribute('aria-checked', String(o === opt)));
      $('#btn-welcome-continue').disabled = false;
    };
  });
  $('#btn-welcome-continue').onclick = () => {
    $('#welcome-modal').classList.add('hidden');
    logEvent('welcome_choice', { choice: state.onboardingChoice });
    // Open Specimen Setup dropdown automatically on the board so user can pick specimen & inspect landmarks before BEGIN
    $('#setup-body').classList.remove('hidden');
    $('#btn-toggle-setup').setAttribute('aria-expanded', 'true');
    smoothReveal($('#setup-body'));
  };

  // Big BEGIN button on main board -> reveals side panels + plops 3D Ink Bottles onto the board + AffectUI AI text reveal!
  function beginCutUpSession() {
    if (!state.preBegin) return;
    state.preBegin = false;
    document.body.classList.remove('pre-begin');
    document.body.classList.toggle('phase-ink', state.phase === 'ink');
    $('#setup-body').classList.add('hidden');
    $('#btn-toggle-setup').setAttribute('aria-expanded', 'false');
    $('#landmarks-panel').classList.add('hidden');
    $('#btn-toggle-landmarks').setAttribute('aria-expanded', 'false');
    syncAllUI();
    resize();
    setTimeout(resize, 120);

    // Plop the 5 3D Ink Bottles smoothly onto the cutting board when starting in 01 Ink!
    if (state.phase === 'ink') triggerBottlesPlop();

    // AffectUI AI-answer card pop-in + word-by-word blurred text streaming across the checklist panel!
    const rightCard = $('#checklist-card');
    if (rightCard) {
      rightCard.classList.remove('ansc-card-in');
      void rightCard.offsetWidth;
      rightCard.classList.add('ansc-card-in');
      const chkTitle = $('#chk-title span');
      if (chkTitle) streamAffectText(chkTitle, chkTitle.textContent.trim(), { speed: 34 });
      rightCard.querySelectorAll('.chk-row').forEach((row, idx) => {
        row.classList.add('ansc-card-in');
        row.style.animationDelay = (90 + idx * 65) + 'ms';
      });
    }
    smoothReveal($('#tray'));
    logEvent('begin_session', { onboardingChoice: state.onboardingChoice, mode: state.mode, site: state.siteKey });
    scheduleRender();
  }
  $('#btn-begin').onclick = beginCutUpSession;

  // Physical 3D PM40 Knife pickup / set-down / plane flip controls & Keyboard Shortcuts
  $('#btn-pickup-knife-rail').onclick = () => setKnifeHeld(true);
  $('#knife-3d-tag').onclick = () => setKnifeHeld(!state.knifeHeld);
  $('#btn-flip-plane-rail').onclick = () => flipKnifePlane();
  $('#btn-putdown-knife').onclick = () => setKnifeHeld(false);
  $('#kh-putdown').onclick = () => setKnifeHeld(false);
  $('#kh-axial').onclick = () => flipKnifePlane('axial');
  $('#kh-sagittal').onclick = () => flipKnifePlane('sagittal');

  window.addEventListener('keydown', e => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if ((e.key === 'r' || e.key === 'R') && state.knifeHeld && state.phase === 'slice' && !state.parallelSliceId) {
      e.preventDefault();
      flipKnifePlane();
    } else if (e.key === 'Escape') {
      if (state.knifeHeld) { e.preventDefault(); setKnifeHeld(false); }
      else if (state.blockPlacing) { e.preventDefault(); armBlockPlacement(false); }
    }
  });

  // Big Slice View "+ Add Block" / "✓ Confirm Block" & Cancel controls
  $('#btn-sv-add-block').onclick = () => {
    if (!state.parallelSliceId) return;
    if (!state.blockPlacing) {
      armBlockPlacement(true);
    } else {
      addSliceBlock(true);
      armBlockPlacement(false);
    }
  };
  $('#btn-sv-cancel-block').onclick = () => armBlockPlacement(false);

  $('#mode-learn').onclick = () => { state.sessionMode = 'learn'; state.hintUsed = true; logEvent('mode', { mode: 'learn' }); refreshAllSliceTextures(); syncAllUI(); scheduleRender(); };
  $('#mode-assess').onclick = () => { state.sessionMode = 'assessment'; state.reviewRevealed = false; logEvent('mode', { mode: 'assessment' }); refreshAllSliceTextures(); syncAllUI(); scheduleRender(); };

  function syncTumourSizeUI() {
    const info = getTumourStagingInfo();
    $('#tumour-size').value = String(state.tumourSizeMm);
    $('#tumour-size-out').value = `${state.tumourSizeMm} mm · ${info.stage}`;
    $('#tumour-size-note').textContent = info.note;
  }

  // Full case reset helper (called by Reset button AND after confirming Specimen Setup changes!)
  function fullCaseReset(nextMode, nextSite, nextSizeMm) {
    if (nextMode !== undefined) state.mode = nextMode;
    if (nextSite !== undefined) state.siteKey = nextSite;
    if (nextSizeMm !== undefined) state.tumourSizeMm = nextSizeMm;
    else if (nextMode === undefined && nextSite === undefined) state.tumourSizeMm = 22;
    syncTumourSizeUI();
    if (state.trayFocusMode) setTrayFocusMode(false);
    if (state.parallelSliceId) { state.parallelSliceId = null; stage.classList.remove('parallel-mode'); }
    $('#cut-plane-pop').classList.remove('show');
    state.heldSliceId = null;
    state.traySelectedSliceId = null;
    state.flyingSlab = null;
    state.boardSlicesActive = false;
    state.boardPieces = null;
    state.stowingInFlight = false;
    state.inkHexMap = {};
    state.sopColors = makeDefaultSopColors();
    state.undoStack = [];
    state.events = [];
    state.reviewRevealed = false;
    state.overlay = false; state.marks = true;
    $('#overlay').checked = false; $('#marks').checked = true;
    $('#btn-undo').disabled = true;
    $('#ink-feedback').innerHTML = '';
    $('#review-modal').classList.add('hidden');
    $('#reset-warn-modal').classList.add('hidden');
    state.pendingReset = null;
    state.phase = 'ink';
    document.body.classList.add('phase-ink');
    document.body.classList.remove('phase-block');
    if ($('#ink-board-feedback')) $('#ink-board-feedback').classList.add('hidden');
    setupProcedure(true);
    updateStageBanner();
    // Only drop/plop the specimen when switching to a DIFFERENT procedure (physical specimen type), NOT tumour centre!
    if (nextMode !== undefined) {
      triggerSpecimenPlop();
    }
  }

  // Specimen Setup Reset Warning Modal (prevents accidental loss of ink, cuts, slices, or blocks!)
  function openSpecimenResetWarning(kind, nextVal, prevVal) {
    state.pendingReset = { kind, nextVal, prevVal };
    const inkCnt = Object.keys(state.inkHexMap).length;
    const cutCnt = state.openCuts.length;
    const slCnt = state.slices.length;
    const blkCnt = state.blocks.length;
    const summaryParts = [];
    if (inkCnt) summaryParts.push(`${inkCnt} inked surface${inkCnt === 1 ? '' : 's'}`);
    if (cutCnt) summaryParts.push(`${cutCnt} knife cut${cutCnt === 1 ? '' : 's'}`);
    if (slCnt) summaryParts.push(`${slCnt} slice${slCnt === 1 ? '' : 's'}`);
    if (blkCnt) summaryParts.push(`${blkCnt} block${blkCnt === 1 ? '' : 's'}`);
    const label = kind === 'proc'
      ? $('#proc').options[$('#proc').selectedIndex]?.textContent || 'new procedure'
      : (kind === 'size' ? `Tumour size ${nextVal} mm (${getTumourStagingInfo(nextVal).stage})` : String(nextVal));
    $('#rwm-msg').textContent = summaryParts.length
      ? `Switching Specimen Setup to "${label}" will reset the current case and clear ${summaryParts.join(', ')}. Do you want to continue?`
      : `Switching Specimen Setup to "${label}" will reset the active case (ink, cuts, slices, and blocks). Do you want to continue?`;
    $('#reset-warn-modal').classList.remove('hidden');
    smoothReveal($('#reset-warn-modal .warn-modal-box'));
  }

  $('#btn-rwm-cancel').onclick = () => {
    const p = state.pendingReset;
    state.pendingReset = null;
    $('#reset-warn-modal').classList.add('hidden');
    if (p) {
      if (p.kind === 'proc') $('#proc').value = String(p.prevVal);
      else if (p.kind === 'size') { state.tumourSizeMm = p.prevVal; syncTumourSizeUI(); }
      else $('#site').value = String(p.prevVal);
    }
  };
  $('#btn-rwm-confirm').onclick = () => {
    const p = state.pendingReset;
    state.pendingReset = null;
    $('#reset-warn-modal').classList.add('hidden');
    if (p) {
      if (p.kind === 'proc') fullCaseReset(p.nextVal, undefined, undefined);
      else if (p.kind === 'size') fullCaseReset(undefined, undefined, p.nextVal);
      else fullCaseReset(undefined, p.nextVal, undefined);
    }
  };

  function hasActiveCaseWork() {
    return Object.keys(state.inkHexMap).length > 0 || state.openCuts.length > 0 || state.slices.length > 0 || state.blocks.length > 0;
  }

  $('#proc').onchange = () => {
    const nextMode = +$('#proc').value;
    if (nextMode === state.mode) return;
    if (!hasActiveCaseWork()) { fullCaseReset(nextMode, undefined, undefined); return; }
    openSpecimenResetWarning('proc', nextMode, state.mode);
  };
  $('#site').onchange = () => {
    const nextSite = $('#site').value;
    if (nextSite === state.siteKey) return;
    if (!hasActiveCaseWork()) {
      // Smoothly move tumour inside the same specimen (no drop/plop animation!)
      state.siteKey = nextSite;
      buildLandmarks();
      updateKnifeContour();
      syncAllUI();
      scheduleRender();
      return;
    }
    openSpecimenResetWarning('site', nextSite, state.siteKey);
  };
  $('#tumour-size').oninput = () => {
    const nextSz = +$('#tumour-size').value;
    const info = getTumourStagingInfo(nextSz);
    $('#tumour-size-out').value = `${nextSz} mm · ${info.stage}`;
    $('#tumour-size-note').textContent = info.note;
    if (!state.openCuts.length && !state.slices.length && !state.blocks.length) {
      state.tumourSizeMm = nextSz;
      renderChecklist();
      scheduleRender();
    }
  };
  $('#tumour-size').onchange = () => {
    const nextSz = +$('#tumour-size').value;
    if (nextSz === state.tumourSizeMm) return;
    if (state.openCuts.length || state.slices.length || state.blocks.length) {
      openSpecimenResetWarning('size', nextSz, state.tumourSizeMm);
    } else {
      state.tumourSizeMm = nextSz;
      syncTumourSizeUI();
      renderChecklist();
      scheduleRender();
    }
  };
  $('#gap').oninput = () => {
    state.gap = +$('#gap').value;
    $('#gap').setAttribute('aria-valuetext', state.gap + '%');
    $('#amount').value = state.gap + '%';
    if (state.gap > 0) { state.activeSliceId = null; state.isolatePiece = null; }
    updateKnifeContour(); updateStageBanner(); syncAllUI(); scheduleRender();
  };
  $('#overlay').onchange = () => { state.overlay = $('#overlay').checked; scheduleRender(); };
  $('#marks').onchange = () => { state.marks = $('#marks').checked; scheduleRender(); };

  // Always-visible Reset
  $('#btn-reset').onclick = () => fullCaseReset(undefined, undefined);

  // Ink controls (both legacy rail handlers & on-board bench bar near the 3D ink bottles!)
  const doInkAuto = () => {
    state.hintUsed = true;
    SURFACE_REGIONS.forEach(r => { state.inkHexMap[r.id] = state.sopColors[r.id].hex; });
    refreshAllSliceTextures();
    logEvent('ink_auto_all', { count: 5 });
    const boardFb = $('#ink-board-feedback');
    if (boardFb) { boardFb.classList.remove('hidden', 'warn'); boardFb.textContent = 'All 5 surfaces auto-inked to your SOP palette.'; }
    syncAllUI(); scheduleRender();
  };
  const doInkClear = () => {
    state.inkHexMap = {};
    $('#ink-feedback').innerHTML = '';
    if ($('#ink-board-feedback')) $('#ink-board-feedback').classList.add('hidden');
    refreshAllSliceTextures();
    logEvent('ink_clear', {});
    syncAllUI(); scheduleRender();
  };
  $('#btn-ink-check').onclick = runInkCheck;
  $('#btn-ink-auto').onclick = doInkAuto;
  $('#btn-ink-clear').onclick = doInkClear;
  $('#btn-proceed-slice').onclick = () => setPhase('slice');
  if ($('#btn-proceed-block')) $('#btn-proceed-block').onclick = () => setPhase('block');
  if ($('#btn-parallel-to-block')) $('#btn-parallel-to-block').onclick = () => {
    const sid = state.parallelSliceId;
    setPhase('block');
    if (sid) enterParallelSlice(sid, 'B', true);
  };
  if ($('#btn-blk-go-slice')) $('#btn-blk-go-slice').onclick = () => setPhase('slice');
  if ($('#btn-blk-auto-slice')) $('#btn-blk-auto-slice').onclick = () => {
    autoBreadSlice8(true);
    const tSl = state.slices.find(s => s.data && s.data.hasTumour) || state.slices[0];
    if (tSl) enterParallelSlice(tSl.id, 'B', false);
  };
  if ($('#btn-blk-tray-view')) $('#btn-blk-tray-view').onclick = () => setTrayFocusMode(true);
  if ($('#btn-ink-check-board')) $('#btn-ink-check-board').onclick = runInkCheck;
  if ($('#btn-ink-auto-board')) $('#btn-ink-auto-board').onclick = doInkAuto;
  if ($('#btn-ink-clear-board')) $('#btn-ink-clear-board').onclick = doInkClear;
  if ($('#btn-proceed-slice-board')) $('#btn-proceed-slice-board').onclick = () => setPhase('slice');

  // Slice controls: collapse separation
  $('#btn-collapse-sep').onclick = () => {
    state.gap = 0; $('#gap').value = '0'; $('#gap').setAttribute('aria-valuetext', '0%'); $('#amount').value = '0%';
    updateKnifeContour(); updateStageBanner(); syncAllUI(); scheduleRender();
  };

  $('#btn-efw-shave').onclick = () => {
    const p = state.pendingEnFaceCut;
    state.pendingEnFaceCut = null;
    $('#enface-warn-modal').classList.add('hidden');
    if (p && p.threatened && p.threatened.length) {
      shaveEnFaceEnd(p.threatened[0]);
    }
  };
  $('#btn-efw-ignore').onclick = () => {
    const p = state.pendingEnFaceCut;
    state.pendingEnFaceCut = null;
    $('#enface-warn-modal').classList.add('hidden');
    if (p && p.executeBoardCut) p.executeBoardCut();
  };

  // Helper: smoothly enter Face B ↑ or Face A ↓ view (ENTIRE opposing specimen half starts solid -> zooms in -> dissolves to 100% transparent!)
  function enterFaceView(faceLetter, refCoordOverride) {
    state.smartMenuSegUid = null;
    if (state.parallelSliceId) {
      const sl = state.slices.find(s => s.id === state.parallelSliceId);
      const ax = sl ? sl.axis : state.sliceAxis;
      const isB = faceLetter === 'B';
      animateCameraTo(ax === 'axial' ? 0 : (isB ? -pi / 2 : pi / 2), ax === 'axial' ? (isB ? pi / 2 : -pi / 2) : 0, 480, 1.0);
      return;
    }
    const ax = (state.boardSegs.length && state.boardSegs[0].axis) || state.sliceAxis;
    state.faceViewMode = faceLetter;
    if (refCoordOverride !== undefined && refCoordOverride !== null) state.faceRefCoord = refCoordOverride;
    else if (state.faceRefCoord === null && state.lastCutCoord !== null) state.faceRefCoord = state.lastCutCoord;
    const isB = faceLetter === 'B';
    // Start solid, rotate to align, then zoom in to 1.46 so the ENTIRE opposing specimen side fades cleanly to 100% transparent!
    animateCameraTo(ax === 'axial' ? 0 : (isB ? -pi / 2 : pi / 2), ax === 'axial' ? (isB ? pi / 2 : -pi / 2) : 0, 1320, 1.46);
    updateStageBanner();
  }

  // Non-overlapping Cut-Plane / Smart Piece Popover actions
  $('#btn-cut-inspect').onclick = () => {
    const id = state.heldSliceId || (state.smartMenuSegUid && state.boardSegs.find(s => s.uid === state.smartMenuSegUid)?.sliceId);
    if (id) enterParallelSlice(id, 'B');
  };
  $('#btn-cut-face-b').onclick = () => {
    const seg = state.smartMenuSegUid ? state.boardSegs.find(s => s.uid === state.smartMenuSegUid) : null;
    enterFaceView('B', seg && seg.hiCap ? seg.hiCap.coord : state.lastCutCoord);
  };
  $('#btn-cut-face-a').onclick = () => {
    const seg = state.smartMenuSegUid ? state.boardSegs.find(s => s.uid === state.smartMenuSegUid) : null;
    enterFaceView('A', seg && seg.loCap ? seg.loCap.coord : state.lastCutCoord);
  };
  $('#btn-cut-keep').onclick = keepSliceOnBoard;
  $('#btn-cut-stow').onclick = () => requestStowSlice(null, false);
  $('#btn-parallel-stow').onclick = () => requestStowSlice(state.parallelSliceId, false);
  $('#btn-exit-parallel').onclick = () => exitParallelSlice(false);
  $('#btn-stow-slice').onclick = () => requestStowSlice(state.parallelSliceId || state.heldSliceId, false);

  // RCPath G091 "Just so you know" slice thickness reminder actions (honours "Don't show me this again")
  function saveThickReminderPref() {
    const chk = $('#chk-tsm-hide');
    if (chk && chk.checked) {
      state.hideThickReminder = true;
      try { localStorage.setItem('vd_hide_thick_reminder', '1'); } catch (_) {}
    }
  }
  $('#btn-tsm-thin').onclick = () => {
    saveThickReminderPref();
    const p = state.pendingThickStow;
    state.pendingThickStow = null;
    $('#thick-slice-modal').classList.add('hidden');
    if (p && p.sliceId) {
      enterParallelSlice(p.sliceId, 'B', false);
      setKnifeHeld(true);
    }
  };
  $('#btn-tsm-keep').onclick = () => {
    saveThickReminderPref();
    keepSliceOnBoard();
  };
  $('#btn-tsm-ack').onclick = () => {
    saveThickReminderPref();
    const p = state.pendingThickStow;
    state.pendingThickStow = null;
    $('#thick-slice-modal').classList.add('hidden');
    if (p) requestStowSlice(p.sliceId, true, p.onDone);
  };

  // Big bold "← Return to 3D View" button near specimen
  $('#btn-return-3d').onclick = () => {
    state.faceViewMode = null;
    state.faceRefCoord = null;
    state.camName = '3D';
    animateCameraTo(-0.52, 0.29, 620, 1.0);
    updateStageBanner();
  };

  // "Move slices to board" / "Stow slices to tray" animated reconstruction toggle in the Slices panel!
  $('#btn-slices-to-board').onclick = () => {
    if (state.heldSliceId || state.stowingInFlight) return;
    animateBoardReconstruction(!state.boardSlicesActive);
  };
  $('#btn-auto-bread').onclick = () => {
    if (state.heldSliceId || state.stowingInFlight) return;
    autoBreadSlice8();
  };
  // Face B ↑ / Face A ↓ orientation buttons (left panel 3D View button removed; big bold Return to 3D View sits near specimen!)
  $('#btn-face-b').onclick = () => enterFaceView('B');
  $('#btn-face-a').onclick = () => enterFaceView('A');

  // Block controls + Sakura Inset Cassette Lock
  $('#btn-unlock-cassette').onclick = () => {
    state.cassetteLocked = !state.cassetteLocked;
    $('#sel-cassette').disabled = state.cassetteLocked;
    $('#btn-unlock-cassette').textContent = state.cassetteLocked ? '🔒 Locked (Change)' : '🔓 Unlocked';
  };
  $('#sel-cassette').onchange = () => {
    state.cassetteKey = $('#sel-cassette').value;
    const cas = CASSETTE_TYPES[state.cassetteKey];
    state.draft.sizeMm = [cas.defW, cas.defH, cas.depth];
    logEvent('cassette_change', { cassetteType: state.cassetteKey });
    updateBlockUI(); scheduleRender();
  };
  $('#btn-blk-face-b').onclick = () => { if (state.parallelSliceId) enterParallelSlice(state.parallelSliceId, 'B', state.blockPlacing); };
  $('#btn-blk-face-a').onclick = () => { if (state.parallelSliceId) enterParallelSlice(state.parallelSliceId, 'A', state.blockPlacing); };
  $('#blk-intent').onchange = updateBlockUI;
  $('#btn-add-block').onclick = () => {
    if (!state.parallelSliceId) return;
    if (!state.blockPlacing) armBlockPlacement(true);
    else { addSliceBlock(true); armBlockPlacement(false); }
  };
  $('#btn-del-block').onclick = removeSelectedBlock;
  $('#btn-popout').onclick = openPopoutTray;
  $('#btn-undo').onclick = performUndo;
  $('#btn-undo').disabled = true;

  // Review modal & Replay
  $('#btn-open-review').onclick = openReviewModal;
  $('#btn-close-review').onclick = () => $('#review-modal').classList.add('hidden');
  $('#btn-replay-play').onclick = () => startReplay(false);
  $('#btn-replay-step').onclick = () => startReplay(true);
  if ($('#rh-play')) $('#rh-play').onclick = () => startReplay(false);
  if ($('#rh-step')) $('#rh-step').onclick = () => startReplay(true);
  if ($('#rh-close')) $('#rh-close').onclick = stopReplayToReview;
  $('#btn-export-json').onclick = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(state.events, null, 2)); $('#replay-status').textContent = 'Event log copied to clipboard.'; }
    catch { $('#replay-status').textContent = 'Copy JSON directly from the log box below.'; }
  };
  $('#btn-download-json').onclick = () => {
    const blob = new Blob([JSON.stringify({ dataset: 'RCPath G091 Oct 2019 · TNM 9', events: state.events }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'virtual-dissector-pancreas-log.json'; a.click(); URL.revokeObjectURL(a.href);
  };

  // Zoom
  $('#zoom-out').onclick = () => { state.zoom = Math.max(0.5, Math.round((state.zoom - 0.15) * 100) / 100); scheduleRender(); };
  $('#zoom-in').onclick = () => { state.zoom = Math.min(2.5, Math.round((state.zoom + 0.15) * 100) / 100); scheduleRender(); };

  // Pointer orbit, pan, 3D PM40 knife live drag & click-to-cut, 3D ink bottle picking, SMART HOVER + SHORT-CLICK piece menu, Slice View cassette placement
  let drag = null;
  let lastHoverPickTs = 0;
  const hoverTip = $('#hover-cursor-tip');
  stage.onpointerdown = e => {
    if (e.target.closest('button, input, select, label') || e.target.closest('#slice-strip, #stage-setup-wrap, #stage-landmarks-wrap, #slice-gallery, #pip-header, #parallel-bar, #cut-plane-pop, #shave-targets, #bottle-tags, #ink-board-bar, #knife-3d-tag, #knife-hud, #slice-block-bar, #btn-begin-wrap')) return;
    stage.setPointerCapture(e.pointerId);
    drag = { x0: e.clientX, y0: e.clientY, t0: performance.now(), btn: e.button, yaw0: state.yaw, pitch0: state.pitch, pan0: [...state.pan], isPan: e.shiftKey || e.button === 2, moved: false };
  };
  stage.onpointermove = e => {
    const rect = stage.getBoundingClientRect();
    const overUI = Boolean(e.target.closest('button, input, select, label, #slice-strip, #stage-setup-wrap, #stage-landmarks-wrap, #slice-gallery, #pip-header, #parallel-bar, #cut-plane-pop, #shave-targets, #bottle-tags, #ink-board-bar, #knife-3d-tag, #knife-hud, #slice-block-bar, #btn-begin-wrap, footer.stage-foot, nav.cam-nav'));
    stage.classList.toggle('knife-hover-ui', state.knifeHeld && overUI);

    // 1. LIVE 3D PM40 KNIFE DRAGGING: move mouse -> 3D knife + cutting plane follow smoothly in real time!
    if (!drag && !overUI && !state.preBegin && !state.trayFocusMode && !state.knifeStroking && state.phase === 'slice' && state.knifeHeld && state.gap === 0 && !state.heldSliceId) {
      updateKnifeFromPointer(e.clientX - rect.left, e.clientY - rect.top);
    }

    // 2. GPU Pick Hover for: 3D PM40 Knife (250), 3D Cradle (251), 3D Ink Bottles (241..245), and Cut Specimen Pieces (1..239)
    if (!drag && !overUI && !state.preBegin && !state.trayFocusMode && !state.boardSlicesActive && !state.stowingInFlight) {
      const wantPick = (state.phase === 'slice' && (state.lastKnife3D || (state.boardSegs.length > 1 && state.lastBoardPieces)))
        || (state.phase === 'ink' && state.lastBottles3D);
      if (wantPick) {
        const now = performance.now();
        if (now - lastHoverPickTs > 45) {
          lastHoverPickTs = now;
          const cRect = canvas.getBoundingClientRect();
          const px = (e.clientX - cRect.left) * (state.W / cRect.width);
          const py = (e.clientY - cRect.top) * (state.H / cRect.height);
          const pid = renderer.pickPieceAt(px, py, {
            W: state.W, H: state.H, yaw: state.yaw, pitch: state.pitch,
            centre: state.centre, zoomScale: state.baseScale * state.zoom, pan: state.pan,
            drawList: getActiveDrawList(), partsOffset: getPartsOffset(),
            boardPieces: (!state.parallelSliceId && state.phase === 'slice' && !state.knifeHeld && state.boardSegs.length > 1) ? state.lastBoardPieces : null,
            knife3D: state.lastKnife3D,
            bottles3D: state.lastBottles3D,
          });
          const nextKnifeHover = pid >= 240 ? pid : 0;
          const nextPieceHover = (pid > 0 && pid < 240) ? pid : 0;
          if (nextKnifeHover !== state.knifeHoverId || nextPieceHover !== state.hoveredPickId) {
            state.knifeHoverId = nextKnifeHover;
            state.hoveredPickId = nextPieceHover;
            if (state.phase === 'ink') {
              state.highlightRegion = (nextKnifeHover >= 241 && nextKnifeHover <= 245) ? (nextKnifeHover - 240) : 0;
            }
            stage.classList.toggle('piece-hover', nextPieceHover > 0 || nextKnifeHover > 0);
            stage.classList.toggle('knife-hover-ui', state.knifeHeld && (overUI || nextKnifeHover === 251));
            scheduleRender();
          }
        }
      }
    } else if (state.hoveredPickId || state.knifeHoverId) {
      state.hoveredPickId = 0;
      state.knifeHoverId = 0;
      stage.classList.remove('piece-hover');
      scheduleRender();
    }

    // 3. Context-Aware Floating Hover Tooltip
    const parSliceForHover = state.parallelSliceId ? state.slices.find(s => s.id === state.parallelSliceId) : null;
    if (!drag && !overUI && !state.preBegin && !state.trayFocusMode && state.phase === 'slice' && state.knifeHeld && state.gap === 0) {
      if (state.knifeHoverId === 251) {
        hoverTip.innerHTML = '<b>Click</b> to set PM40 knife down';
      } else if (parSliceForHover && state.parThinPos !== null) {
        const topMm = Math.max(0, parSliceForHover.hi - state.parThinPos).toFixed(1);
        const botMm = Math.max(0, state.parThinPos - parSliceForHover.lo).toFixed(1);
        hoverTip.innerHTML = `<span style="color:#fbbf24;font-weight:700">PM40</span> · Thin cut <b>${topMm} + ${botMm} mm</b> · <b>Click</b> to slice`;
      } else if (state.heldSliceId) {
        hoverTip.innerHTML = `Choose <b>Inspect</b>, <b>Keep</b>, or <b>Move to tray</b> for ${state.heldSliceId}`;
      } else {
        const th = getThreatenedEnFaceSpecs(state.sliceAxis, state.slicePos);
        const coordTxt = `${state.sliceAxis === 'axial' ? 'Y' : 'X'} = ${state.slicePos >= 0 ? '+' : ''}${state.slicePos.toFixed(1)} mm`;
        hoverTip.innerHTML = th.length
          ? `<span style="color:#fbbf24;font-weight:700">⚠ Crosses ${th[0].short}</span> · ${coordTxt} · Click to warn or shave ✂`
          : `<span style="color:#94ffaf;font-weight:700">PM40</span> · <b>${coordTxt}</b> · <b>Click</b> to cut <span style="color:#9ac2c6">(R-click flips)</span>`;
      }
      hoverTip.style.display = 'block';
      const tipW = hoverTip.offsetWidth || 210;
      hoverTip.style.left = Math.max(10, Math.min(rect.width - tipW - 20, e.clientX - rect.left)) + 'px';
      hoverTip.style.top = Math.max(58, e.clientY - rect.top) + 'px';
    } else if (!drag && !overUI && !state.preBegin && state.knifeHoverId === 250) {
      hoverTip.innerHTML = '<b>Click</b> to pick up 3D PM40 knife';
      hoverTip.style.display = 'block';
      const tipW = hoverTip.offsetWidth || 210;
      hoverTip.style.left = Math.max(10, Math.min(rect.width - tipW - 20, e.clientX - rect.left)) + 'px';
      hoverTip.style.top = Math.max(58, e.clientY - rect.top) + 'px';
    } else if (!drag && !overUI && !state.preBegin && state.knifeHoverId >= 241 && state.knifeHoverId <= 245) {
      const reg = REGION_BY_ID[state.knifeHoverId - 240];
      hoverTip.innerHTML = reg ? `<b>Click</b> to dip into <b>${reg.short}</b> ink bottle` : '';
      hoverTip.style.display = reg ? 'block' : 'none';
      hoverTip.style.left = (e.clientX - rect.left) + 'px';
      hoverTip.style.top = (e.clientY - rect.top) + 'px';
    } else if (!drag && !overUI && !state.preBegin && !state.trayFocusMode && !state.thinAnimInFlight && state.phase === 'block' && parSliceForHover && state.blockPlacing) {
      const uv = screenToCutFaceUV(e.clientX - rect.left, e.clientY - rect.top, parSliceForHover, state.draft.face);
      const inside = uv && uv[0] >= parSliceForHover.data.uMin && uv[0] <= parSliceForHover.data.uMax && uv[1] >= parSliceForHover.data.vMin && uv[1] <= parSliceForHover.data.vMax;
      if (inside) {
        if (!state.blockPosLocked) {
          state.draft.centreUVmm = [Math.round(uv[0] * 10) / 10, Math.round(uv[1] * 10) / 10];
          updateBlockUI();
          scheduleRender();
        }
        const info = (state.sessionMode === 'learn' || state.reviewRevealed)
          ? describeSlicePoint(parSliceForHover.data, uv[0], uv[1], state.inkHexMap) : null;
        const actionMsg = state.blockPosLocked ? '<b>Click</b> cassette to confirm (or click elsewhere to move)' : '<b>Click</b> to position block';
        hoverTip.innerHTML = info
          ? `${actionMsg} · <span style="color:#94ffaf">${info.label}</span>`
          : actionMsg;
        hoverTip.style.display = 'block';
        hoverTip.style.left = (e.clientX - rect.left) + 'px';
        hoverTip.style.top = (e.clientY - rect.top) + 'px';
      } else {
        hoverTip.style.display = 'none';
      }
    } else if (!drag && !overUI && !state.preBegin && !state.trayFocusMode && !state.thinAnimInFlight && (state.phase === 'slice' || state.phase === 'block') && parSliceForHover && (state.sessionMode === 'learn' || state.reviewRevealed)) {
      const uv = screenToCutFaceUV(e.clientX - rect.left, e.clientY - rect.top, parSliceForHover, state.draft.face);
      const info = uv ? describeSlicePoint(parSliceForHover.data, uv[0], uv[1], state.inkHexMap) : null;
      if (info) {
        hoverTip.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${info.color};margin-right:6px;vertical-align:middle"></span><b>${info.label}</b> <span style="color:#9ac2c6">· ${info.detail}</span>`;
        hoverTip.style.display = 'block';
        hoverTip.style.left = (e.clientX - rect.left) + 'px';
        hoverTip.style.top = (e.clientY - rect.top) + 'px';
      } else {
        hoverTip.style.display = 'none';
      }
    } else {
      hoverTip.style.display = 'none';
    }

    if (!drag) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (!drag.moved) return;
    if (drag.isPan) state.pan = [drag.pan0[0] + dx * state.dpr, drag.pan0[1] - dy * state.dpr];
    else { state.yaw = drag.yaw0 + 0.0085 * dx; state.pitch = Math.max(-pi / 2, Math.min(pi / 2, drag.pitch0 + 0.0085 * dy)); state.camName = ''; }
    scheduleRender();
  };
  stage.onpointerleave = () => {
    hoverTip.style.display = 'none';
    if (state.hoveredPickId || state.knifeHoverId) { state.hoveredPickId = 0; state.knifeHoverId = 0; stage.classList.remove('piece-hover'); scheduleRender(); }
  };
  stage.onpointerup = e => {
    if (!drag) return;
    const btn = drag.btn;
    const wasShortClick = !drag.moved && (performance.now() - drag.t0 < 380);
    drag = null;
    if (!wasShortClick || state.preBegin) return;

    // Hybrid P40 Knife Plane Flip: short right-click while holding 3D PM40 knife rotates it 90° (Axial <-> Sagittal)
    if (btn === 2) {
      if (state.phase === 'slice' && state.knifeHeld && !state.parallelSliceId && !state.trayFocusMode) {
        flipKnifePlane();
      }
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left, cssY = e.clientY - rect.top;
    const pickPxX = cssX * (state.W / rect.width), pickPxY = cssY * (state.H / rect.height);

    // 02 Slice & Block: Check 3D PM40 Knife (250) & Cradle (251) first!
    if (state.phase === 'slice' && !state.trayFocusMode && state.lastKnife3D) {
      const kpid = renderer.pickPieceAt(pickPxX, pickPxY, {
        W: state.W, H: state.H, yaw: state.yaw, pitch: state.pitch,
        centre: state.centre, zoomScale: state.baseScale * state.zoom, pan: state.pan,
        drawList: getActiveDrawList(), partsOffset: getPartsOffset(),
        boardPieces: null, knife3D: state.lastKnife3D, bottles3D: null,
      });
      if (kpid === 250 && !state.knifeHeld) {
        setKnifeHeld(true);
        return;
      }
      if (kpid === 251 && state.knifeHeld) {
        setKnifeHeld(false);
        return;
      }
      // Holding the 3D PM40 knife & clicked on the specimen/board -> physical slicing stroke & cut!
      if (state.knifeHeld && !state.stowingInFlight && state.gap === 0) {
        updateKnifeFromPointer(cssX, cssY);
        triggerKnifeCutWithStroke();
        return;
      }
    }

    // 03 Block (Slice View): Click slice to lock cassette position, or click inside locked cassette to stamp block!
    if (state.phase === 'block' && state.parallelSliceId && state.blockPlacing) {
      const sl = state.slices.find(s => s.id === state.parallelSliceId);
      if (sl) {
        const uv = screenToCutFaceUV(cssX, cssY, sl, state.draft.face);
        if (uv && uv[0] >= sl.data.uMin && uv[0] <= sl.data.uMax && uv[1] >= sl.data.vMin && uv[1] <= sl.data.vMax) {
          const halfW = state.draft.sizeMm[0] * 0.5, halfH = state.draft.sizeMm[1] * 0.5;
          const insideLocked = state.blockPosLocked
            && Math.abs(uv[0] - state.draft.centreUVmm[0]) <= halfW
            && Math.abs(uv[1] - state.draft.centreUVmm[1]) <= halfH;
          if (insideLocked) {
            addSliceBlock(true);
            armBlockPlacement(false);
          } else {
            state.draft.centreUVmm = [Math.round(uv[0] * 10) / 10, Math.round(uv[1] * 10) / 10];
            state.blockPosLocked = true;
            updateBlockUI();
            scheduleRender();
          }
        }
      }
      return;
    }

    // 02 Slice & Block (Main board, knife resting): Smart Short-Click on any cut specimen piece opens its non-overlapping action menu!
    if (state.phase === 'slice' && !state.knifeHeld && !state.trayFocusMode && !state.parallelSliceId && !state.boardSlicesActive && !state.stowingInFlight && state.boardSegs.length > 1 && state.lastBoardPieces) {
      const pid = renderer.pickPieceAt(pickPxX, pickPxY, {
        W: state.W, H: state.H, yaw: state.yaw, pitch: state.pitch,
        centre: state.centre, zoomScale: state.baseScale * state.zoom, pan: state.pan,
        drawList: getActiveDrawList(), partsOffset: getPartsOffset(),
        boardPieces: state.lastBoardPieces, knife3D: null, bottles3D: null,
      });
      const clickedSeg = pid ? state.boardSegs.find(s => s.pickId === pid) : null;
      if (clickedSeg) {
        if (!state.heldSliceId) state.smartMenuSegUid = clickedSeg.uid;
        scheduleRender();
      } else if (state.smartMenuSegUid) {
        state.smartMenuSegUid = null;
        scheduleRender();
      }
      return;
    }

    // 01 Ink: Click a 3D ink bottle on the board (241..245) to pick up that dye, OR click the specimen surface to paint!
    if (state.phase === 'ink' && getProcedureFlags().head) {
      if (state.lastBottles3D) {
        const bpid = renderer.pickPieceAt(pickPxX, pickPxY, {
          W: state.W, H: state.H, yaw: state.yaw, pitch: state.pitch,
          centre: state.centre, zoomScale: state.baseScale * state.zoom, pan: state.pan,
          drawList: getActiveDrawList(), partsOffset: getPartsOffset(),
          boardPieces: null, knife3D: null, bottles3D: state.lastBottles3D,
        });
        if (bpid >= 241 && bpid <= 245) {
          state.activeBrushRegion = bpid - 240;
          syncInkUI();
          scheduleRender();
          return;
        }
      }
      const hit = renderer.pickSurfaceAt(pickPxX, pickPxY, {
        W: state.W, H: state.H, yaw: state.yaw, pitch: state.pitch,
        centre: state.centre, zoomScale: state.baseScale * state.zoom, pan: state.pan,
        drawList: getActiveDrawList(), partsOffset: getPartsOffset(),
      });
      if (hit.regionId >= 1 && hit.regionId <= 5) {
        paintRegion(hit.regionId, state.sopColors[state.activeBrushRegion].hex, true);
      }
      return;
    }
  };
  stage.onlostpointercapture = () => { drag = null; };
  stage.oncontextmenu = e => e.preventDefault();

  // Wheel ownership: scrolling over Block Tray, Serial Slices, or Stage Dropdowns scrolls THAT list, NEVER the specimen!
  $('#tray').addEventListener('wheel', e => {
    const cards = $('#tray-cards');
    if (cards.scrollWidth > cards.clientWidth) {
      e.preventDefault();
      e.stopPropagation();
      cards.scrollLeft += (e.deltaY || 0) + (e.deltaX || 0);
    }
  }, { passive: false });

  stage.addEventListener('wheel', e => {
    if (window.innerWidth <= 1060 || e.ctrlKey) return;
    // Never zoom the specimen when scrolling inside stage overlays, slices list, or gallery
    if (e.target.closest('#slice-strip, #stage-setup-wrap, #stage-landmarks-wrap, #slice-gallery')) return;
    e.preventDefault();
    if (e.shiftKey) {
      state.gap = Math.max(0, Math.min(100, Math.round(state.gap + Math.sign(e.deltaY) * 6)));
      $('#gap').value = String(state.gap); $('#gap').dispatchEvent(new Event('input'));
    } else {
      state.zoom = Math.max(0.5, Math.min(2.5, Math.round((state.zoom - Math.sign(e.deltaY) * 0.1) * 100) / 100));
      scheduleRender();
    }
  }, { passive: false });

  // First-load choreography: Dither masks loading -> Dither dissolves to clean board -> Specimen drops from above & plops with jiggle -> Welcome modal!
  onSplashDoneCb = () => {
    resize();
    playBoardDitherReveal(
      () => triggerSpecimenPlop(() => {
        $('#welcome-modal').classList.remove('hidden');
      }),
      null
    );
  };
  setupProcedure(true);
  syncTumourSizeUI();
  updateStageBanner();
  resize();
  new ResizeObserver(resize).observe(stage);
  bootLoader.finish();
  } // end initApp
})();
