// ============================================================
// loader.js — Originkit VectorWordmark WebGL Loading Splash
// Wordmark: "Loading" · 3-handle lattice rig labelled with
// RCPath G091 pancreatic block keys (A1, A4, B5, C2, D1, F7...)
// ============================================================

function startVectorLoadingScreen(onReadyToReveal) {
  const host = document.getElementById('boot-loader');
  const canvas = document.getElementById('loader-gl');
  const progBar = document.getElementById('loader-bar-fill');
  const progTxt = document.getElementById('loader-status');
  const skipBtn = document.getElementById('loader-skip');
  if (!host || !canvas) {
    return { setProgress() {}, finish() { if (onReadyToReveal) onReadyToReveal(); } };
  }

  const MAX_DPR = 2;
  const REF_WIDTH = 1200;
  const MAX_TEX = 4096;
  const HANDLES = 3;
  const CELL_ASPECT = 0.6;
  const DRIFT_X = 0.08;
  const DRIFT_Y = 0.04;
  const DRIFT_RATE = 1.3;
  const DRIFT_RATE_Y = 1.3 * 1.3;
  const SWEEP_RATE = 0.52;
  const SWEEP_BAND = 0.28;
  const RESNAP = 0.2;
  const DAMP_REF = 20;
  const SPEED_REF = 50;
  const LABEL_MAX = 0.72;
  const DOT_DIAMETER = 4 / 440;
  const DOT_PITCH = 12 / 440;

  // Sequential Specimen A block keys (A1, A2, A3, A4, A5...) replacing raw coordinate vectors
  const BLOCK_KEYS = [
    'A1', 'A2', 'A3', 'A4', 'A5', 'A6',
    'A7', 'A8', 'A9', 'A10', 'A11', 'A12',
    'A13', 'A14', 'A15', 'A16', 'A17', 'A18',
  ];

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const fract = x => x - Math.floor(x);

  const VERT = `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }`;

  const FRAG = `
  precision highp float;
  uniform sampler2D uMap;
  uniform vec2 uRes;
  uniform vec2 uAtlas;
  uniform vec2 uPtr;
  uniform float uReach;
  uniform vec3 uText;
  uniform vec3 uShade;
  uniform vec4 uAccent;
  uniform vec2 uV0;
  uniform vec2 uV1;
  uniform vec2 uV2;
  uniform float uHalf;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }
  vec2 blurRG(vec2 uv, float e) {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float th = radians(fi / 6.0 * 360.0);
      vec2 dir = vec2(cos(th), sin(th));
      vec2 off = dir * (hash(vec2(fi, uv.x + uv.y)) + e);
      sum += texture2D(uMap, uv + off * e);
    }
    return (sum / 6.0).rg;
  }
  vec2 segment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    vec2 ap = p - a;
    float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
    return vec2(length(ap - ab * t), t);
  }
  float stroke(float d, float lw, float px) {
    return 1.0 - smoothstep(lw, lw + px, d);
  }
  float dashedLine(vec2 p, vec2 a, vec2 b, float lw, float px) {
    vec2 s = segment(p, a, b);
    float dash = step(0.5, fract(s.y * length(b - a) * 100.0));
    return stroke(s.x, lw, px) * dash;
  }
  float boxEdge(vec2 p, vec2 c, float h, float lw, float px) {
    vec2 q = abs(p - c) - vec2(h);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    return stroke(abs(d), lw, px);
  }
  void main() {
    float aspect = uRes.x / uRes.y;
    vec2 E = (vUv * uRes - (uRes - uAtlas) * 0.5) / uAtlas;
    float inside = step(0.0, E.x) * step(E.x, 1.0) * step(0.0, E.y) * step(E.y, 1.0);
    vec2 safeUv = clamp(E, 0.0, 1.0);

    float b = clamp(1.0 - E.y * 3.5, 0.0, 1.0) * 0.008;
    vec2 soft = blurRG(safeUv, b);
    vec2 sharp = blurRG(safeUv, b * 0.1);

    float d = length((vUv - uPtr) / vec2(1.0, aspect));
    float k = 1.0 - pow(smoothstep(0.0, max(uReach, 1e-4), d), 3.0);

    float mask = mix(soft.r, sharp.g, k) * inside;
    vec3 fill = mix(uShade, uText, smoothstep(0.0, 1.0, E.y));

    vec2 P = vec2(vUv.x * aspect, vUv.y);
    float px = 1.0 / uRes.y;
    float lw = px * 0.2;
    float lines = max(
      max(dashedLine(P, uV0, uV1, lw, px), dashedLine(P, uV1, uV2, lw, px)),
      dashedLine(P, uV2, uV0, lw, px)
    );
    float boxes = max(
      max(boxEdge(P, uV0, uHalf, lw, px), boxEdge(P, uV1, uHalf, lw, px)),
      boxEdge(P, uV2, uHalf, lw, px)
    );
    float A = max(lines, boxes) * uAccent.a * (1.0 - vUv.y);

    vec4 card = vec4(fill * mask, mask);
    vec4 comp = vec4(uAccent.rgb * A, A) + card * (1.0 - A);
    gl_FragColor = comp * pow(clamp(E.y, 0.0, 1.0), 0.7);
  }`;

  function compileShaderProg(gl, vs, fs) {
    const make = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    return p;
  }

  function buildAtlas(text, drawFontPx, dpr) {
    const probe = document.createElement('canvas').getContext('2d');
    if (!probe) return null;
    const setFont = (ctx, px) => {
      ctx.font = `normal 800 ${px}px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
      try { if ('letterSpacing' in ctx) ctx.letterSpacing = '-0.02em'; } catch (_) {}
    };
    const measure = px => {
      setFont(probe, px);
      const m = probe.measureText(text);
      return {
        w: Math.max(1, m.width),
        asc: m.actualBoundingBoxAscent || px * 0.8,
        desc: m.actualBoundingBoxDescent || px * 0.22,
      };
    };
    let fpx = Math.max(8, drawFontPx * dpr);
    let m = measure(fpx);
    let pad = fpx * 0.12;
    const over = Math.max((m.w + pad * 2) / MAX_TEX, (m.asc + m.desc + pad * 2) / MAX_TEX);
    if (over > 1) { fpx = Math.max(8, fpx / over); m = measure(fpx); pad = fpx * 0.12; }
    const w = Math.max(1, Math.ceil(m.w + pad * 2));
    const h = Math.max(1, Math.ceil(m.asc + m.desc + pad * 2));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    setFont(ctx, fpx);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.globalCompositeOperation = 'lighter';

    ctx.fillStyle = '#ff0000';
    ctx.fillText(text, pad, pad + m.asc);

    const block = m.asc + m.desc;
    ctx.strokeStyle = '#00ff00';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, block * DOT_DIAMETER);
    ctx.setLineDash([0, Math.max(2, block * DOT_PITCH)]);
    ctx.strokeText(text, pad, pad + m.asc);

    const cssPerPx = drawFontPx / fpx;
    return { canvas: c, cssW: w * cssPerPx, cssH: h * cssPerPx };
  }

  const attrs = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'high-performance' };
  const gl = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
  const labelEls = [0, 1, 2].map(i => document.getElementById('loader-lbl-' + i));

  let alive = true;
  let raf = 0;
  let dismissed = false;
  const startTime = performance.now();
  const MIN_DISPLAY_MS = 1850;
  let workDone = false;

  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    alive = false;
    if (raf) cancelAnimationFrame(raf);
    host.classList.add('fade-out');
    setTimeout(() => {
      host.remove();
      if (onReadyToReveal) onReadyToReveal();
    }, 420);
  }

  if (skipBtn) skipBtn.onclick = dismiss;

  if (!gl) {
    return {
      setProgress(pct, msg) {
        if (progBar) progBar.style.width = pct + '%';
        if (progTxt && msg) progTxt.textContent = msg;
      },
      finish() { setTimeout(dismiss, 400); },
    };
  }

  const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  const prog = compileShaderProg(gl, VERT, FRAG);
  const U = {
    map: gl.getUniformLocation(prog, 'uMap'),
    res: gl.getUniformLocation(prog, 'uRes'),
    atlas: gl.getUniformLocation(prog, 'uAtlas'),
    ptr: gl.getUniformLocation(prog, 'uPtr'),
    reach: gl.getUniformLocation(prog, 'uReach'),
    text: gl.getUniformLocation(prog, 'uText'),
    shade: gl.getUniformLocation(prog, 'uShade'),
    accent: gl.getUniformLocation(prog, 'uAccent'),
    v0: gl.getUniformLocation(prog, 'uV0'),
    v1: gl.getUniformLocation(prog, 'uV1'),
    v2: gl.getUniformLocation(prog, 'uV2'),
    half: gl.getUniformLocation(prog, 'uHalf'),
  };

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.BLEND);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const cfg = {
    text: 'Loading',
    fontSize: 200,
    reach: 290,
    speed: 55,
    damping: 60,
    handleSize: 109,
    spread: 27,
  };

  let boxW = Math.max(1, host.offsetWidth), boxH = Math.max(1, host.offsetHeight);
  let dpr = 1, bufW = 0, bufH = 0, atlasRatioW = 1, atlasRatioH = 1, atlasKey = '', boxDirty = true;

  const drawFontPx = () => cfg.fontSize * (boxW / REF_WIDTH);
  function resize() {
    boxW = Math.max(1, host.offsetWidth);
    boxH = Math.max(1, host.offsetHeight);
    dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(boxW * dpr));
    const h = Math.max(1, Math.round(boxH * dpr));
    if (w === bufW && h === bufH) return;
    bufW = w; bufH = h; canvas.width = w; canvas.height = h;
  }

  function rebuildAtlas() {
    const px = Math.max(24, drawFontPx());
    const atlas = buildAtlas(cfg.text, px, dpr);
    if (!atlas) return;
    atlasRatioW = Math.max(1e-4, atlas.cssW / px);
    atlasRatioH = Math.max(1e-4, atlas.cssH / px);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const cw = atlas.canvas.width, ch = atlas.canvas.height;
    const pot = (cw & (cw - 1)) === 0 && (ch & (ch - 1)) === 0;
    if (isGL2 || pot) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
  }

  const target = { x: 0.05, y: 0.5 };
  const eased = { x: 0.05, y: 0.5 };
  const cells = [0, 1, 2].map(() => ({ x: 0.2, y: 0.5 }));
  const verts = [0, 1, 2].map(() => ({ x: 0.2, y: 0.5 }));
  const cellKeys = ['A1', 'A2', 'A3'];
  let hasPointer = false, sweepClock = RESNAP, driftT = 0, last = 0;

  function blockKeyForCell(sx, sy, slotIdx) {
    const h = Math.abs(Math.floor(Math.sin(sx * 91.7 + sy * 213.3 + slotIdx * 17.1) * 43758.5453));
    return BLOCK_KEYS[h % BLOCK_KEYS.length];
  }

  function snap(x, y, cw, ch) {
    const cx = Math.floor(x / cw), cy = Math.floor(y / ch);
    const found = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const px = (cx + i + 0.5) * cw, py = (cy + j + 0.5) * ch;
        found.push({ x: px, y: py, sx: cx + i, sy: cy + j, d: Math.hypot(px - x, py - y) });
      }
    }
    found.sort((a, b) => a.d - b.d);
    const used = new Set();
    for (let i = 0; i < HANDLES; i++) {
      const f = found[i + 1];
      cells[i].x = f.x; cells[i].y = f.y;
      let k = blockKeyForCell(f.sx, f.sy, i);
      let tries = 0;
      while (used.has(k) && tries < BLOCK_KEYS.length) {
        k = BLOCK_KEYS[(BLOCK_KEYS.indexOf(k) + 1) % BLOCK_KEYS.length];
        tries++;
      }
      used.add(k);
      cellKeys[i] = k;
    }
  }

  const onMove = e => {
    hasPointer = true;
    const r = host.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    target.x = (e.clientX - r.left) / r.width;
    target.y = 1 - (e.clientY - r.top) / r.height;
  };
  host.addEventListener('pointermove', onMove);
  const ro = new ResizeObserver(() => { boxDirty = true; });
  ro.observe(host);

  function frame(now) {
    if (!alive) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016;
    last = now;

    if (boxDirty) { boxDirty = false; resize(); }
    const key = `${dpr}|${Math.ceil(Math.max(24, drawFontPx()) / 64)}`;
    if (key !== atlasKey) { atlasKey = key; rebuildAtlas(); }

    const rate = cfg.speed / SPEED_REF;
    const cw = Math.max(0.01, cfg.spread / 100);
    const ch = cw * CELL_ASPECT;
    const aspect = boxW / boxH;

    if (!hasPointer) {
      const band = (atlasRatioH * Math.max(24, drawFontPx())) / boxH;
      target.x += dt * SWEEP_RATE * rate;
      target.y = (1 - band) / 2 + SWEEP_BAND * band;
      if (target.x > 1.35) { target.x = -0.35; eased.x = -0.35; }
      sweepClock += dt;
      if (sweepClock >= RESNAP) { sweepClock = 0; snap(target.x * aspect, target.y, cw, ch); }
    } else {
      snap(target.x * aspect, target.y, cw, ch);
    }

    const damp = clamp((cfg.damping / 100) * DAMP_REF * dt, 0, 1);
    eased.x += (target.x - eased.x) * damp;
    eased.y += (target.y - eased.y) * damp;

    driftT += dt * rate;
    for (let i = 0; i < HANDLES; i++) {
      const c = cells[i];
      const sx = Math.round(c.x / cw - 0.5), sy = Math.round(c.y / ch - 0.5);
      const h1 = fract(Math.sin(sx * 127.1 + sy * 311.7) * 43758.5453);
      const h2 = fract(Math.sin(sx * 269.5 + sy * 183.3) * 43758.5453);
      verts[i].x = c.x + DRIFT_X * cw * Math.sin(driftT * DRIFT_RATE + h1 * Math.PI * 2);
      verts[i].y = c.y + DRIFT_Y * ch * Math.sin(driftT * DRIFT_RATE_Y + h2 * Math.PI * 2);
    }

    const half = (cfg.handleSize * Math.min(1, boxW / REF_WIDTH)) / 2;
    for (let i = 0; i < HANDLES; i++) {
      const el = labelEls[i];
      if (!el) continue;
      const bx = verts[i].x / aspect, by = verts[i].y;
      el.style.transform = `translate(${bx * boxW - half}px, ${(1 - by) * boxH - half - 18}px)`;
      el.style.opacity = String(LABEL_MAX);
      el.textContent = cellKeys[i];
    }

    gl.viewport(0, 0, bufW, bufH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniform1i(U.map, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform2f(U.res, boxW, boxH);
    const px = Math.max(24, drawFontPx());
    gl.uniform2f(U.atlas, atlasRatioW * px, atlasRatioH * px);
    gl.uniform2f(U.ptr, eased.x, eased.y);
    gl.uniform1f(U.reach, Math.max(1, cfg.reach) / boxW);
    gl.uniform3f(U.text, 0.94, 0.98, 0.98);
    gl.uniform3f(U.shade, 0.52, 0.78, 0.76);
    gl.uniform4f(U.accent, 0.66, 0.94, 0.85, 0.72);
    gl.uniform2f(U.v0, verts[0].x, verts[0].y);
    gl.uniform2f(U.v1, verts[1].x, verts[1].y);
    gl.uniform2f(U.v2, verts[2].x, verts[2].y);
    gl.uniform1f(U.half, half / boxH);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (workDone && now - startTime >= MIN_DISPLAY_MS) {
      dismiss();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  raf = requestAnimationFrame(frame);

  return {
    setProgress(pct, msg) {
      if (progBar) progBar.style.width = pct + '%';
      if (progTxt && msg) progTxt.textContent = msg;
    },
    finish() {
      workDone = true;
      if (progBar) progBar.style.width = '100%';
      if (progTxt) progTxt.textContent = 'Ready · Virtual Dissector (RCPath G091)';
    },
  };
}
