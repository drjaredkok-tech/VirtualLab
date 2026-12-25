// ============================================================
// engine.js — Zero-dependency WebGL2 Renderer, 5-Colour SOP Region
// Classifier, Multi-Slice Axial/Sagittal Engine, En-Face Targets,
// and RCPath G091 Auto-Labelling Block Analyzer
// ============================================================

const COLORS = {
  Head: [238, 165, 98],
  Body: [238, 165, 98],
  Duodenum: [211, 122, 110],
  Classical: [211, 122, 110],
  CBD: [151, 193, 100],
  Duct: [85, 204, 223],
  TailDuct: [85, 204, 223],
  Spleen: [150, 66, 89],
  Lesion: [231, 55, 102],
};

// User's departmental 5-colour inking protocol (CBD un-inked; sampled en face as A2)
// SMA=Red, SMV=Blue, Transection=Green, Anterior=Yellow, Posterior=Black
const SURFACE_REGIONS = [
  { id: 3, key: 'sma', label: 'SMA margin (uncinate)', short: 'SMA', code: 'B', isMargin: true, rule: '<1 mm = involved', defaultHex: '#dc2626', defaultName: 'Red' },
  { id: 2, key: 'smv', label: 'SMV margin (groove)', short: 'SMV', code: 'C', isMargin: true, rule: '<1 mm = involved', defaultHex: '#2563eb', defaultName: 'Blue' },
  { id: 4, key: 'neck', label: 'Transection margin', short: 'Neck', code: 'A1', isMargin: true, rule: 'En face margin', defaultHex: '#16a34a', defaultName: 'Green' },
  { id: 5, key: 'anterior', label: 'Anterior surface (free)', short: 'Anterior', code: 'E', isMargin: false, rule: 'Breach only (1 mm rule N/A)', defaultHex: '#eab308', defaultName: 'Yellow' },
  { id: 1, key: 'posterior', label: 'Posterior margin', short: 'Posterior', code: 'D', isMargin: true, rule: '<1 mm = involved', defaultHex: '#18181b', defaultName: 'Black' },
];

const REGION_BY_ID = Object.fromEntries(SURFACE_REGIONS.map(r => [r.id, r]));

const CASSETTE_TYPES = {
  sakura_inset: { id: 'sakura_inset', name: 'Sakura Inset Cassette', maxW: 25, maxH: 20, depth: 3, defW: 18, defH: 12, label: 'Sakura Inset (25×20×3 mm)' },
  standard: { id: 'standard', name: 'Standard Biopsy Cassette', maxW: 24, maxH: 18, depth: 3, defW: 16, defH: 12, label: 'Standard (24×18×3 mm)' },
  megablock: { id: 'megablock', name: 'Megablock / Super-Cassette', maxW: 50, maxH: 40, depth: 4, defW: 36, defH: 26, label: 'Megablock (50×40×4 mm)' },
};

function hexToRgb01(hex) {
  const h = (hex || '#18181b').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Decode embedded raw base64 meshes into Float32/Uint16 arrays + surface region IDs
function decodeMeshes(rawObj) {
  const out = {};
  let meshIndex = 1;
  for (const [key, [n, b64]] of Object.entries(rawObj)) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ab = bytes.buffer;
    const v16 = new Int16Array(ab, 0, n * 3);
    const n8 = new Int8Array(ab, n * 6, n * 3);
    const l8 = new Uint8Array(ab, n * 9, n);
    const faces = new Uint16Array(ab, n * 10);

    const pos = new Float32Array(n * 3);
    const norm = new Float32Array(n * 3);
    const light = new Float32Array(n);
    const region = new Float32Array(n);
    const min = [1e9, 1e9, 1e9];
    const max = [-1e9, -1e9, -1e9];

    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const x = v16[j] / 160, y = v16[j + 1] / 160, z = v16[j + 2] / 160;
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
      if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
      if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
      if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;

      let nx = n8[j] / 126, ny = n8[j + 1] / 126, nz = n8[j + 2] / 126;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      norm[j] = nx; norm[j + 1] = ny; norm[j + 2] = nz;
      light[i] = l8[i] / 192;
      region[i] = classifySurfaceRegion(key, x, y, z, nx, ny, nz);
    }

    out[key] = {
      key, meshId: meshIndex++, n, pos, norm, light, region, faces, min, max,
      centroid: [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5],
      rgb: COLORS[key].map(c => c / 255),
    };
  }
  return out;
}

// 5-surface region classifier on Head (CBD stays un-inked = 0)
function classifySurfaceRegion(key, x, y, z, nx, ny, nz) {
  if (key !== 'Head') return 0;
  // 4: Pancreatic neck transection (Green)
  if (x > 10.5 && nx > 0.42 && y > -9.5) return 4;
  // 3: SMA / uncinate margin (Red)
  if (y < -6.5 && x > 0.5 && (nx > 0.15 || nz < -0.15)) return 3;
  // 2: SMV vascular groove (Blue)
  if (x > -2.5 && y >= -6.5 && y <= 14.5 && nz < 0.22 && (nx > 0.08 || nz < -0.25)) return 2;
  // 5: Anterior free surface (Yellow)
  if (nz > 0.25) return 5;
  // 1: Posterior margin (Black)
  if (nz < -0.22) return 1;
  return z >= 0 ? 5 : 1;
}

function classifyHeadBoundaryPoint(x, y, z, outNx, outNz) {
  if (x > 10.5 && outNx > 0.35 && y > -9.5) return 4;
  if (y < -6.5 && x > 0.5 && (outNx > 0.12 || outNz < -0.15)) return 3;
  if (x > -2.5 && y >= -6.5 && y <= 14.5 && outNz < 0.22 && (outNx > 0.05 || outNz < -0.22)) return 2;
  if (outNz > 0.22) return 5;
  if (outNz < -0.18) return 1;
  return z >= 0 ? 5 : 1;
}

// ============================================================
// Exact Mesh-Plane Scanline Slicer (Multi-Slice Serial Support)
// ============================================================
const SLICE_RES = 360;
const TISSUE = { VOID: 0, BOWEL: 1, PARENCHYMA: 2, CBD: 3, DUCT: 4, TUMOUR: 5, SPLEEN: 6 };

function sliceMeshWithPlane(mesh, axis, cutVal, scaleFactor, offset) {
  const { pos, faces } = mesh;
  const segs = [];
  const ox = offset[0], oy = offset[1], oz = offset[2];
  const r = scaleFactor;

  for (let i = 0; i < faces.length; i += 3) {
    const i0 = faces[i] * 3, i1 = faces[i + 1] * 3, i2 = faces[i + 2] * 3;
    const x0 = pos[i0] * r + ox, y0 = pos[i0 + 1] * r + oy, z0 = pos[i0 + 2] * r + oz;
    const x1 = pos[i1] * r + ox, y1 = pos[i1 + 1] * r + oy, z1 = pos[i1 + 2] * r + oz;
    const x2 = pos[i2] * r + ox, y2 = pos[i2 + 1] * r + oy, z2 = pos[i2 + 2] * r + oz;

    const d0 = (axis === 'axial' ? y0 : x0) - cutVal;
    const d1 = (axis === 'axial' ? y1 : x1) - cutVal;
    const d2 = (axis === 'axial' ? y2 : x2) - cutVal;
    const s0 = d0 > 0, s1 = d1 > 0, s2 = d2 > 0;
    if (s0 === s1 && s1 === s2) continue;

    const pts = [];
    const checkEdge = (ax, ay, az, da, sa, bx, by, bz, db, sb) => {
      if (sa === sb) return;
      const t = da / (da - db);
      const px = ax + t * (bx - ax), py = ay + t * (by - ay), pz = az + t * (bz - az);
      pts.push(axis === 'axial' ? [px, pz] : [pz, py]);
    };
    checkEdge(x0, y0, z0, d0, s0, x1, y1, z1, d1, s1);
    checkEdge(x1, y1, z1, d1, s1, x2, y2, z2, d2, s2);
    checkEdge(x2, y2, z2, d2, s2, x0, y0, z0, d0, s0);
    if (pts.length === 2) segs.push(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
  }
  return segs;
}

function rasterizeMaskFromSegs(segs, uMin, uMax, vMin, vMax, res) {
  const mask = new Uint8Array(res * res);
  if (!segs.length) return mask;
  const du = (uMax - uMin) / res, dv = (vMax - vMin) / res;
  const xs = [];
  for (let row = 0; row < res; row++) {
    const v = vMin + (row + 0.5) * dv;
    xs.length = 0;
    for (let i = 0; i < segs.length; i += 4) {
      const u0 = segs[i], v0 = segs[i + 1], u1 = segs[i + 2], v1 = segs[i + 3];
      if ((v0 <= v && v1 > v) || (v1 <= v && v0 > v)) {
        xs.push(u0 + ((v - v0) / (v1 - v0)) * (u1 - u0));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    const pairs = Math.floor(xs.length / 2) * 2;
    const rowOff = row * res;
    for (let k = 0; k < pairs; k += 2) {
      let c0 = Math.floor((xs[k] - uMin) / du);
      let c1 = Math.ceil((xs[k + 1] - uMin) / du);
      if (c1 < 0 || c0 >= res) continue;
      if (c0 < 0) c0 = 0;
      if (c1 >= res) c1 = res - 1;
      for (let c = c0; c <= c1; c++) mask[rowOff + c] = 1;
    }
  }
  return mask;
}

function buildCutFaceData(meshes, activeKeys, lesionScale, partsOffset, axis, cutVal, inkHexMap, assessmentMode) {
  let uMin = 1e9, uMax = -1e9, vMin = 1e9, vMax = -1e9;
  const segsByKey = {};
  for (const key of activeKeys) {
    const r = key === 'Lesion' ? lesionScale : 1;
    const segs = sliceMeshWithPlane(meshes[key], axis, cutVal, r, partsOffset[key]);
    segsByKey[key] = segs;
    for (let i = 0; i < segs.length; i += 2) {
      const u = segs[i], v = segs[i + 1];
      if (u < uMin) uMin = u; if (u > uMax) uMax = u;
      if (v < vMin) vMin = v; if (v > vMax) vMax = v;
    }
  }
  if (uMin > uMax) return null;

  const pad = 6;
  const span = Math.max(uMax - uMin, vMax - vMin) + pad * 2;
  const uMid = (uMin + uMax) * 0.5, vMid = (vMin + vMax) * 0.5;
  uMin = uMid - span * 0.5; uMax = uMid + span * 0.5;
  vMin = vMid - span * 0.5; vMax = vMid + span * 0.5;

  const res = SLICE_RES;
  const mmPerPx = span / res;
  const labels = new Uint8Array(res * res);
  const masks = {};
  for (const key of activeKeys) {
    masks[key] = rasterizeMaskFromSegs(segsByKey[key], uMin, uMax, vMin, vMax, res);
  }

  const bowelMask = masks.Classical || masks.Duodenum;
  if (bowelMask) for (let i = 0; i < labels.length; i++) if (bowelMask[i]) labels[i] = TISSUE.BOWEL;
  if (masks.Spleen) for (let i = 0; i < labels.length; i++) if (masks.Spleen[i]) labels[i] = TISSUE.SPLEEN;
  if (masks.Head) for (let i = 0; i < labels.length; i++) if (masks.Head[i]) labels[i] = TISSUE.PARENCHYMA;
  if (masks.Body) for (let i = 0; i < labels.length; i++) if (masks.Body[i]) labels[i] = TISSUE.PARENCHYMA;
  if (masks.Lesion) for (let i = 0; i < labels.length; i++) if (masks.Lesion[i]) labels[i] = TISSUE.TUMOUR;
  if (masks.CBD) for (let i = 0; i < labels.length; i++) if (masks.CBD[i]) labels[i] = TISSUE.CBD;
  if (masks.Duct) for (let i = 0; i < labels.length; i++) if (masks.Duct[i]) labels[i] = TISSUE.DUCT;
  if (masks.TailDuct) for (let i = 0; i < labels.length; i++) if (masks.TailDuct[i]) labels[i] = TISSUE.DUCT;

  // Illustrative duodenal lumen
  const wallPx = Math.max(4, Math.round(3.8 / mmPerPx));
  if (bowelMask) {
    const dist = new Int16Array(res * res).fill(999);
    for (let r = 1; r < res - 1; r++) {
      const ro = r * res;
      for (let c = 1; c < res - 1; c++) {
        const idx = ro + c;
        if (!bowelMask[idx]) { dist[idx] = 0; continue; }
        if (!bowelMask[idx - 1] || !bowelMask[idx + 1] || !bowelMask[idx - res] || !bowelMask[idx + res]) dist[idx] = 1;
      }
    }
    for (let r = 1; r < res - 1; r++) for (let c = 1; c < res - 1; c++) {
      const idx = r * res + c;
      if (dist[idx] > 1) dist[idx] = Math.min(dist[idx], dist[idx - 1] + 1, dist[idx - res] + 1);
    }
    for (let r = res - 2; r >= 1; r--) for (let c = res - 2; c >= 1; c--) {
      const idx = r * res + c;
      if (dist[idx] > 1) dist[idx] = Math.min(dist[idx], dist[idx + 1] + 1, dist[idx + res] + 1);
    }
    for (let i = 0; i < labels.length; i++) if (labels[i] === TISSUE.BOWEL && dist[i] > wallPx) labels[i] = TISSUE.VOID;
  }

  // Margin region rim map on Head exterior boundary
  const marginMap = new Uint8Array(res * res);
  const headMask = masks.Head;
  const presentMargins = new Set();
  if (headMask && axis === 'axial') {
    const rimPx = Math.max(3, Math.round(1.6 / mmPerPx));
    for (let r = 2; r < res - 2; r++) {
      for (let c = 2; c < res - 2; c++) {
        const idx = r * res + c;
        if (!headMask[idx]) continue;
        let gx = 0, gz = 0, nearEdge = false;
        for (let dr = -rimPx; dr <= rimPx; dr += 2) {
          for (let dc = -rimPx; dc <= rimPx; dc += 2) {
            const rr = r + dr, cc = c + dc;
            if (rr < 0 || rr >= res || cc < 0 || cc >= res || !headMask[rr * res + cc]) {
              nearEdge = true; gx += dc; gz += dr;
            }
          }
        }
        if (!nearEdge) continue;
        const x = uMin + (c + 0.5) * mmPerPx, z = vMin + (r + 0.5) * mmPerPx;
        if (bowelMask && x < -16 && gx < 0) continue;
        const gl = Math.hypot(gx, gz) || 1;
        const rid = classifyHeadBoundaryPoint(x, cutVal, z, gx / gl, gz / gl);
        marginMap[idx] = rid;
        presentMargins.add(rid);
      }
    }
  }

  // Detect structures present on this serial slice for auto-labelling the Slice Strip!
  const hasTumour = labels.includes(TISSUE.TUMOUR);
  const hasParenchyma = labels.includes(TISSUE.PARENCHYMA);
  const hasBowel = labels.includes(TISSUE.BOWEL);
  const hasCBD = labels.includes(TISSUE.CBD);
  const hasDuct = labels.includes(TISSUE.DUCT);
  const hasSpleen = labels.includes(TISSUE.SPLEEN);
  const hasAmpulla = axis === 'axial' && cutVal >= -10 && cutVal <= -2 && hasBowel && (hasCBD || hasDuct);

  const detectedTags = [];
  if (hasTumour) detectedTags.push('Tumour');
  if (hasAmpulla) detectedTags.push('Ampulla');
  if (hasDuct) detectedTags.push('MPD');
  if (hasCBD) detectedTags.push('CBD');
  if (presentMargins.has(3)) detectedTags.push('SMA');
  if (presentMargins.has(2)) detectedTags.push('SMV');
  if (presentMargins.has(1)) detectedTags.push('Post');
  if (hasBowel) detectedTags.push('Duod');
  if (hasSpleen) detectedTags.push('Spleen');
  if (!detectedTags.length && hasParenchyma) detectedTags.push('Parenchyma');

  // Render procedural cut-face canvas
  const canvas = document.createElement('canvas');
  canvas.width = res; canvas.height = res;
  const ctx2d = canvas.getContext('2d');
  const img = ctx2d.createImageData(res, res);
  const px = img.data;

  const renderFaceTexture = (curInkHexMap, isAssessment, revealGroundTruth) => {
    for (let r = 0; r < res; r++) {
      const v = vMin + (r + 0.5) * mmPerPx;
      const ro = r * res;
      for (let c = 0; c < res; c++) {
        const idx = ro + c;
        const t = labels[idx];
        const k = idx * 4;
        if (t === TISSUE.VOID) { px[k] = px[k + 1] = px[k + 2] = px[k + 3] = 0; continue; }
        const u = uMin + (c + 0.5) * mmPerPx;
        const lob = Math.sin(u * 0.95) * Math.cos(v * 0.95) * 0.5 + Math.sin((u + v) * 1.7 + 0.4) * 0.3 + Math.cos(u * 2.6 - v * 2.1) * 0.2;
        const grain = Math.sin(u * 6.3 + v * 4.7) * 0.5 + 0.5;
        let R = 225, G = 180, B = 132;

        if (t === TISSUE.PARENCHYMA) {
          const septa = Math.abs(lob) < 0.09 ? -22 : 0;
          R = 232 + lob * 16 + septa; G = 188 + lob * 14 + septa; B = 128 + lob * 10 + septa * 0.6;
        } else if (t === TISSUE.BOWEL) {
          R = 208 + lob * 15 + grain * 8; G = 136 + lob * 12 + grain * 6; B = 128 + lob * 10;
        } else if (t === TISSUE.SPLEEN) {
          R = 148 + lob * 14; G = 66 + lob * 8; B = 86 + lob * 10;
        } else if (t === TISSUE.CBD) {
          const inner = labels[idx - 1] === TISSUE.CBD && labels[idx + 1] === TISSUE.CBD && labels[idx - res] === TISSUE.CBD && labels[idx + res] === TISSUE.CBD;
          R = inner ? 48 : 152; G = inner ? 78 : 198; B = inner ? 42 : 104;
        } else if (t === TISSUE.DUCT) {
          const inner = labels[idx - 1] === TISSUE.DUCT && labels[idx + 1] === TISSUE.DUCT && labels[idx - res] === TISSUE.DUCT && labels[idx + res] === TISSUE.DUCT;
          R = inner ? 32 : 102; G = inner ? 96 : 212; B = inner ? 112 : 230;
        } else if (t === TISSUE.TUMOUR) {
          if (isAssessment && !revealGroundTruth) {
            R = 214 + grain * 14 - lob * 8; G = 198 + grain * 12 - lob * 7; B = 182 + grain * 10 - lob * 5;
          } else {
            const hatch = ((r + c) % 7 === 0) ? -28 : 0;
            R = 226 + grain * 12 + hatch * 0.4; G = 86 + grain * 18 + hatch; B = 124 + grain * 16 + hatch * 0.6;
          }
        }

        const regId = marginMap[idx];
        if (regId && curInkHexMap[regId]) {
          const rgb = hexToRgb01(curInkHexMap[regId]);
          R = rgb[0] * 255 * 0.88 + R * 0.12;
          G = rgb[1] * 255 * 0.88 + G * 0.12;
          B = rgb[2] * 255 * 0.88 + B * 0.12;
        } else if (regId) {
          R *= 0.88; G *= 0.88; B *= 0.88;
        }
        px[k] = Math.max(0, Math.min(255, R));
        px[k + 1] = Math.max(0, Math.min(255, G));
        px[k + 2] = Math.max(0, Math.min(255, B));
        px[k + 3] = 255;
      }
    }
    ctx2d.putImageData(img, 0, 0);
  };

  renderFaceTexture(inkHexMap, assessmentMode, false);

  // Small thumbnail dataURL for the Serial Slice Strip
  const makeSliceThumb = () => {
    const t = document.createElement('canvas');
    t.width = 76; t.height = 76;
    const c = t.getContext('2d');
    c.fillStyle = '#071418';
    c.fillRect(0, 0, 76, 76);
    c.drawImage(canvas, 2, 2, 72, 72);
    return t.toDataURL('image/png');
  };

  return {
    axis, cutVal, uMin, uMax, vMin, vMax, span, mmPerPx, res,
    labels, marginMap, canvas, renderFaceTexture, makeSliceThumb,
    hasTumour, hasParenchyma, hasBowel, hasCBD, hasDuct, hasAmpulla,
    presentMargins: [...presentMargins],
    detectedTags,
  };
}

// Lookup human-readable anatomical label at any (u, v) mm coordinate on a slice face
function describeSlicePoint(sliceData, u, v, inkHexMap) {
  if (!sliceData) return null;
  const { uMin, vMin, mmPerPx, res, labels, marginMap } = sliceData;
  const c = Math.floor((u - uMin) / mmPerPx);
  const r = Math.floor((v - vMin) / mmPerPx);
  if (c < 0 || c >= res || r < 0 || r >= res) return null;
  const idx = r * res + c;
  const mId = marginMap[idx];
  if (mId && REGION_BY_ID[mId]) {
    const reg = REGION_BY_ID[mId];
    return {
      label: reg.label + (inkHexMap && inkHexMap[mId] ? ' (Inked)' : ''),
      detail: reg.rule,
      color: (inkHexMap && inkHexMap[mId]) || reg.defaultHex,
    };
  }
  const t = labels[idx];
  if (t === TISSUE.TUMOUR) return { label: 'Tumour (schematic lesion)', detail: 'Pancreatic head mass', color: '#ef4679' };
  if (t === TISSUE.DUCT) return { label: 'Main pancreatic duct (MPD)', detail: 'Sample G4 / F10', color: '#68dcee' };
  if (t === TISSUE.CBD) return { label: 'Common bile duct (CBD)', detail: 'Sample G2 / F9', color: '#97c164' };
  if (t === TISSUE.BOWEL) return { label: 'Duodenal wall', detail: 'Muscularis & mucosa · F7', color: '#d37a6e' };
  if (t === TISSUE.PARENCHYMA) return { label: 'Pancreatic parenchyma', detail: 'Lobulated gland · G3 / F5', color: '#eea562' };
  if (t === TISSUE.SPLEEN) return { label: 'Splenic parenchyma', detail: 'Distal / total specimen', color: '#964259' };
  return null;
}

// ============================================================
// RCPath G091 Block Analyzer & Auto-Labeller
// ============================================================
function analyzeBlockOnCutFace(sliceData, centreUVmm, sizeMm, rotationDeg, inkHexMap) {
  const [cu, cv] = centreUVmm;
  const [wMm, hMm] = sizeMm;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const hw = wMm * 0.5, hh = hMm * 0.5;
  const { uMin, vMin, mmPerPx, res, labels, marginMap, axis, cutVal } = sliceData;

  const counts = { void: 0, bowel: 0, parenchyma: 0, cbd: 0, duct: 0, tumour: 0, spleen: 0 };
  const marginHits = {};
  const tumourPts = [];
  const marginPts = [];
  const step = 0.55;
  let total = 0;

  for (let lu = -hw + step * 0.5; lu <= hw; lu += step) {
    for (let lv = -hh + step * 0.5; lv <= hh; lv += step) {
      total++;
      const u = cu + lu * cos - lv * sin;
      const v = cv + lu * sin + lv * cos;
      const c = Math.floor((u - uMin) / mmPerPx);
      const r = Math.floor((v - vMin) / mmPerPx);
      if (c < 0 || c >= res || r < 0 || r >= res) { counts.void++; continue; }
      const idx = r * res + c;
      const t = labels[idx];
      if (t === TISSUE.VOID) counts.void++;
      else if (t === TISSUE.BOWEL) counts.bowel++;
      else if (t === TISSUE.PARENCHYMA) counts.parenchyma++;
      else if (t === TISSUE.CBD) counts.cbd++;
      else if (t === TISSUE.DUCT) counts.duct++;
      else if (t === TISSUE.TUMOUR) { counts.tumour++; tumourPts.push([u, v]); }
      else if (t === TISSUE.SPLEEN) counts.spleen++;

      const m = marginMap[idx];
      if (m) { marginHits[m] = (marginHits[m] || 0) + 1; marginPts.push([u, v, m]); }
    }
  }

  const tissuePct = Math.round(((total - counts.void) / Math.max(1, total)) * 100);
  const sampledMargins = Object.entries(marginHits).filter(([, cnt]) => cnt >= 3).map(([id]) => Number(id));
  const hasTumour = counts.tumour >= 4;
  const hasParenchyma = counts.parenchyma >= 6;
  const hasBowel = counts.bowel >= 6;
  const hasCBD = counts.cbd >= 2;
  const hasDuct = counts.duct >= 2;
  const hasAmpulla = axis === 'axial' && cutVal >= -11 && cutVal <= -1 && hasBowel && (hasCBD || hasDuct || Math.hypot(cu + 35, cv + 2) < 15);

  let minTumourMarginMm = null;
  let nearestMarginId = null;
  if (tumourPts.length && marginPts.length) {
    let bestSq = 1e9;
    const tStep = Math.max(1, Math.floor(tumourPts.length / 70));
    const mStep = Math.max(1, Math.floor(marginPts.length / 70));
    for (let i = 0; i < tumourPts.length; i += tStep) {
      const [tu, tv] = tumourPts[i];
      for (let j = 0; j < marginPts.length; j += mStep) {
        const [mu, mv, mid] = marginPts[j];
        const dSq = (tu - mu) ** 2 + (tv - mv) ** 2;
        if (dSq < bestSq) { bestSq = dSq; nearestMarginId = mid; }
      }
    }
    minTumourMarginMm = Math.round(Math.sqrt(bestSq) * 10) / 10;
  }

  // Determine all RCPath G091 checklist keys fulfilled by this block (a megablock can cover multiple!)
  const fulfilled = new Set();
  if (sampledMargins.includes(3)) fulfilled.add('B_sma');
  if (sampledMargins.includes(2)) fulfilled.add('C_smv');
  if (sampledMargins.includes(1)) fulfilled.add('D_post');
  if (sampledMargins.includes(5)) fulfilled.add('E_ant');
  if (hasTumour) {
    fulfilled.add('F_rep');
    if (hasParenchyma) { fulfilled.add('F_edge'); fulfilled.add('F_panc'); }
    if (hasBowel) fulfilled.add('F_duod');
    if (hasAmpulla) fulfilled.add('F_amp');
    if (hasCBD) fulfilled.add('F_cbd');
    if (hasDuct) fulfilled.add('F_mpd');
  } else {
    if (hasAmpulla) fulfilled.add('G_amp');
    if (hasCBD) fulfilled.add('G_cbd');
    if (hasParenchyma) fulfilled.add('G_bg');
    if (hasDuct) fulfilled.add('G_mpd');
  }

  // Primary auto-label for Learn mode (matching G091 B/C/D/E/F/G block groups)
  let autoGroup = 'F', autoIntent = 'Representative tumour', autoMethod = 'Perpendicular section';
  if (tissuePct < 18) {
    autoGroup = 'X'; autoIntent = 'Empty lumen / void'; autoMethod = 'No tissue sampled';
  } else if (hasTumour && sampledMargins.includes(3)) {
    autoGroup = 'B'; autoIntent = 'Tumour to SMA margin (uncinate)';
  } else if (hasTumour && sampledMargins.includes(2)) {
    autoGroup = 'C'; autoIntent = 'Tumour to SMV margin (vascular groove)';
  } else if (hasTumour && sampledMargins.includes(1)) {
    autoGroup = 'D'; autoIntent = 'Tumour to posterior margin';
  } else if (hasTumour && sampledMargins.includes(5)) {
    autoGroup = 'E'; autoIntent = 'Tumour to anterior surface (breach rule)';
  } else if (hasTumour && hasAmpulla) {
    autoGroup = 'F8'; autoIntent = 'Tumour with ampulla';
  } else if (hasTumour && hasBowel) {
    autoGroup = 'F7'; autoIntent = 'Tumour with duodenal wall';
  } else if (hasTumour && hasCBD) {
    autoGroup = 'F9'; autoIntent = 'Tumour with common bile duct';
  } else if (hasTumour && hasDuct) {
    autoGroup = 'F10'; autoIntent = 'Tumour with main pancreatic duct';
  } else if (hasTumour && hasParenchyma) {
    autoGroup = 'F5'; autoIntent = 'Tumour edge with adjacent pancreas';
  } else if (hasTumour) {
    autoGroup = 'F1'; autoIntent = 'Representative tumour centre';
  } else if (sampledMargins.includes(3)) {
    autoGroup = 'B'; autoIntent = 'SMA margin (uncinate)';
  } else if (sampledMargins.includes(2)) {
    autoGroup = 'C'; autoIntent = 'SMV groove margin';
  } else if (sampledMargins.includes(1)) {
    autoGroup = 'D'; autoIntent = 'Posterior margin';
  } else if (sampledMargins.includes(5)) {
    autoGroup = 'E'; autoIntent = 'Anterior free surface';
  } else if (hasAmpulla) {
    autoGroup = 'G1'; autoIntent = 'Ampulla of Vater';
  } else if (hasCBD) {
    autoGroup = 'G2'; autoIntent = 'Common bile duct';
  } else if (hasDuct) {
    autoGroup = 'G4'; autoIntent = 'Main pancreatic duct';
  } else if (hasParenchyma) {
    autoGroup = 'G3'; autoIntent = 'Background pancreatic parenchyma';
  } else {
    autoGroup = 'G5'; autoIntent = 'Duodenal / adjacent tissue';
  }

  const structures = [];
  if (hasTumour) structures.push('Tumour');
  if (hasParenchyma) structures.push('Parenchyma');
  if (hasBowel) structures.push('Duodenal wall');
  if (hasAmpulla) structures.push('Ampulla');
  if (hasCBD) structures.push('CBD');
  if (hasDuct) structures.push('Main pancreatic duct');
  if (counts.spleen >= 6) structures.push('Spleen');
  for (const mId of sampledMargins) {
    const r = REGION_BY_ID[mId];
    if (r) structures.push(r.label + (inkHexMap[mId] ? ' (inked)' : ''));
  }

  const trueMarginSampled = sampledMargins.some(id => REGION_BY_ID[id]?.isMargin);
  return {
    emptyWarning: tissuePct < 18,
    hasTumour, hasParenchyma, hasBowel, hasCBD, hasDuct, hasAmpulla,
    sampledMargins, trueMarginSampled,
    anteriorOnly: sampledMargins.length > 0 && !trueMarginSampled,
    tumourToMarginContinuous: hasTumour && trueMarginSampled && tissuePct >= 35,
    minTumourMarginMm, nearestMarginId,
    autoGroup, autoIntent, autoMethod,
    fulfilled: [...fulfilled],
    structures: structures.length ? structures : ['Empty / lumen only'],
  };
}

function renderBlockThumbnail(sliceData, centreUVmm, sizeMm, rotationDeg) {
  const thumb = document.createElement('canvas');
  thumb.width = 112; thumb.height = 112;
  const ctx = thumb.getContext('2d');
  ctx.fillStyle = '#091a20';
  ctx.fillRect(0, 0, 112, 112);
  const [cu, cv] = centreUVmm, [wMm, hMm] = sizeMm;
  const { uMin, vMin, span, canvas } = sliceData;
  const viewMm = Math.max(wMm, hMm) * 1.45;
  const pxPerMm = 112 / viewMm;
  ctx.save();
  ctx.translate(56, 56);
  ctx.rotate((-rotationDeg * Math.PI) / 180);
  ctx.drawImage(canvas, (uMin - cu) * pxPerMm, (vMin - cv) * pxPerMm, span * pxPerMm, span * pxPerMm);
  ctx.strokeStyle = '#a8f0d8';
  ctx.lineWidth = 2.4;
  ctx.strokeRect((-wMm * 0.5) * pxPerMm, (-hMm * 0.5) * pxPerMm, wMm * pxPerMm, hMm * pxPerMm);
  ctx.restore();
  return thumb.toDataURL('image/png');
}

function renderEnFaceThumbnail(code, title, accentHex) {
  const thumb = document.createElement('canvas');
  thumb.width = 112; thumb.height = 112;
  const ctx = thumb.getContext('2d');
  ctx.fillStyle = '#091a20';
  ctx.fillRect(0, 0, 112, 112);
  // Schematic en-face tissue shave disc
  ctx.beginPath();
  ctx.arc(56, 52, 32, 0, Math.PI * 2);
  ctx.fillStyle = code === 'A1' ? '#e2ae74' : code === 'A2' ? '#95be65' : '#d28478';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = accentHex || '#a8f0d8';
  ctx.stroke();
  if (code === 'A1' || code === 'A2') {
    // Central duct lumen
    ctx.beginPath();
    ctx.arc(56, 52, code === 'A1' ? 7 : 10, 0, Math.PI * 2);
    ctx.fillStyle = code === 'A1' ? '#246677' : '#35542d';
    ctx.fill();
  } else {
    // Bowel lumen ring
    ctx.beginPath();
    ctx.arc(56, 52, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#1b353c';
    ctx.fill();
  }
  ctx.fillStyle = '#d8f5ee';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(code + ' EN FACE', 56, 102);
  return thumb.toDataURL('image/png');
}

function computeBlockOverlap(b1, b2) {
  if (!b1.centreUVmm || !b2.centreUVmm || b1.face !== b2.face) return 0;
  const [u1, v1] = b1.centreUVmm, [w1, h1] = b1.sizeMm;
  const [u2, v2] = b2.centreUVmm, [w2, h2] = b2.sizeMm;
  const r1 = (b1.rotationDeg * Math.PI) / 180, c1 = Math.cos(r1), s1 = Math.sin(r1);
  const r2 = (b2.rotationDeg * Math.PI) / 180, c2 = Math.cos(r2), s2 = Math.sin(r2);
  let hits = 0, total = 0;
  for (let lu = -w1 * 0.5; lu <= w1 * 0.5; lu += 1.0) {
    for (let lv = -h1 * 0.5; lv <= h1 * 0.5; lv += 1.0) {
      total++;
      const wu = u1 + lu * c1 - lv * s1, wv = v1 + lu * s1 + lv * c1;
      const du = wu - u2, dv = wv - v2;
      if (Math.abs(du * c2 + dv * s2) <= w2 * 0.5 && Math.abs(-du * s2 + dv * c2) <= h2 * 0.5) hits++;
    }
  }
  return hits / Math.max(1, total);
}

// ============================================================
// Zero-Dependency WebGL2 Renderer
// ============================================================
function createWebGL2Renderer(canvas, meshes) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL2 is required.');

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  const link = (vsSrc, fsSrc) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };

  const meshVS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aNorm;
  layout(location=2) in float aLight;
  layout(location=3) in float aRegion;
  uniform vec3 uOffset;
  uniform float uScaleMesh;
  uniform vec3 uPieceShift;
  uniform float uPieceScale;
  uniform vec3 uPiecePivot;
  uniform vec3 uSpecScale;
  uniform float uSpecDropY;
  uniform vec3 uCentre;
  uniform mat3 uViewRot;
  uniform vec2 uViewport;
  uniform float uZoomScale;
  uniform vec2 uPan;
  out vec3 vLocalPos;
  out vec3 vModelPos;
  out vec3 vObjNorm;
  out vec3 vViewPos;
  out vec3 vViewNorm;
  out float vLight;
  out float vRegion;
  void main(){
    // Pure rigid-body vertex transform + springy landing plop (dropY + squash/stretch around uCentre)!
    vec3 localP = aPos * uScaleMesh + uOffset;
    vLocalPos = localP;
    vModelPos = aPos;
    vObjNorm = normalize(aNorm);
    vec3 scaledP = uPiecePivot + (localP - uPiecePivot) * uPieceScale;
    vec3 worldP = scaledP + uPieceShift;
    worldP = uCentre + (worldP - uCentre) * uSpecScale + vec3(0.0, uSpecDropY, 0.0);
    vec3 vp = uViewRot * (worldP - uCentre);
    vViewPos = vp;
    vViewNorm = normalize(uViewRot * aNorm);
    vLight = aLight;
    vRegion = aRegion;
    gl_Position = vec4((vp.x * uZoomScale + uPan.x) / (uViewport.x * 0.5), (vp.y * uZoomScale + uPan.y) / (uViewport.y * 0.5), -vp.z / 520.0, 1.0);
  }`;

  const meshFS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vLocalPos;
  in vec3 vModelPos;
  in vec3 vObjNorm;
  in vec3 vViewPos;
  in vec3 vViewNorm;
  in float vLight;
  in float vRegion;
  uniform vec3 uColor;
  uniform float uAlpha;
  uniform float uPieceAlpha;
  uniform int uPieceHighlight;
  uniform int uPattern;
  uniform int uMatKind; // 0=internal, 1=Head (5 textured surfaces), 2=Body, 3=Bowel, 4=Spleen
  uniform int uClipMode;
  uniform int uClipAxis;
  uniform float uClipVal;
  uniform int uSlabOnly;
  uniform vec2 uSlabRange;
  uniform int uRemovedCount;
  uniform int uRemovedAxis;
  uniform vec2 uRemovedSlabs[12];
  uniform vec3 uInkColors[7];
  uniform float uInkActive[7];
  uniform int uHighlightRegion;
  uniform int uShowRegions;
  uniform int uHighlightSlab;
  uniform vec2 uHighlightSlabRange;
  out vec4 fragColor;

  // Fast sin-free 3D hashes & procedural anatomical surface fields
  vec3 hash33(vec3 p){
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float hash31(vec3 p){
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float vnoise(vec3 p){
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0,0.0,0.0));
    float n100 = hash31(i + vec3(1.0,0.0,0.0));
    float n010 = hash31(i + vec3(0.0,1.0,0.0));
    float n110 = hash31(i + vec3(1.0,1.0,0.0));
    float n001 = hash31(i + vec3(0.0,0.0,1.0));
    float n101 = hash31(i + vec3(1.0,0.0,1.0));
    float n011 = hash31(i + vec3(0.0,1.0,1.0));
    float n111 = hash31(i + vec3(1.0,1.0,1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
  // 3D Voronoi cellular distance field -> plump pancreatic cobblestone lobules (F2 - F1 = crisp interlobular septa!)
  vec2 voronoiLobules(vec3 p){
    vec3 n = floor(p);
    vec3 f = fract(p);
    float f1 = 8.0;
    float f2 = 8.0;
    for(int k = -1; k <= 1; k++){
      for(int j = -1; j <= 1; j++){
        for(int i = -1; i <= 1; i++){
          vec3 g = vec3(float(i), float(j), float(k));
          vec3 o = hash33(n + g) * 0.78 + 0.11;
          vec3 r = g + o - f;
          float d = dot(r, r);
          if(d < f1){ f2 = f1; f1 = d; }
          else if(d < f2){ f2 = d; }
        }
      }
    }
    float d1 = sqrt(f1);
    float d2 = sqrt(f2);
    return vec2(d1, d2 - d1);
  }

  // Exact per-fragment classifier matching classifySurfaceRegion() -> razor-sharp borders, zero vertex bleed!
  int classifyHeadFrag(vec3 p, vec3 on){
    if(p.x > 10.5 && on.x > 0.42 && p.y > -9.5) return 4;
    if(p.y < -6.5 && p.x > 0.5 && (on.x > 0.15 || on.z < -0.15)) return 3;
    if(p.x > -2.5 && p.y >= -6.5 && p.y <= 14.5 && on.z < 0.22 && (on.x > 0.08 || on.z < -0.25)) return 2;
    if(on.z > 0.25) return 5;
    if(on.z < -0.22) return 1;
    return p.z >= 0.0 ? 5 : 1;
  }

  void main(){
    float cAxis = (uClipAxis == 0) ? vLocalPos.y : vLocalPos.x;
    if(uSlabOnly == 1){
      if(cAxis < uSlabRange.x || cAxis > uSlabRange.y) discard;
    } else {
      if(uClipMode == 1 && cAxis < uClipVal) discard;
      if(uClipMode == -1 && cAxis > uClipVal) discard;
      if(uRemovedCount > 0){
        float rc = (uRemovedAxis == 0) ? vLocalPos.y : vLocalPos.x;
        for(int i = 0; i < 12; i++){
          if(i >= uRemovedCount) break;
          if(rc > uRemovedSlabs[i].x && rc < uRemovedSlabs[i].y) discard;
        }
      }
    }

    vec3 N = normalize(vViewNorm);
    if(!gl_FrontFacing) N = -N;
    vec3 p = vModelPos;
    vec3 on = normalize(vObjNorm);
    vec3 col = uColor;
    int rid = (uMatKind == 1) ? classifyHeadFrag(p, on) : int(floor(vRegion + 0.5));

    // Procedural anatomical surface contours, heightfields & material roughness!
    float bumpH = 0.0;
    float bumpAmp = 0.0;
    float specAmt = 0.22;
    float specPow = 24.0;
    float aoMul = 1.0;

    if(uMatKind == 1){
      // Smooth per-fragment anatomical transition masks across all 5 Head surfaces
      float mNeck = smoothstep(9.6, 11.1, p.x) * smoothstep(0.32, 0.52, on.x) * smoothstep(-10.5, -8.5, p.y);
      float mSMA  = (1.0 - mNeck) * smoothstep(-5.4, -7.6, p.y) * smoothstep(-0.6, 1.6, p.x) * max(smoothstep(0.06, 0.26, on.x), smoothstep(-0.05, -0.26, on.z));
      float mSMV  = (1.0 - mNeck) * (1.0 - mSMA) * smoothstep(-3.6, -1.4, p.x) * smoothstep(-7.4, -5.6, p.y) * smoothstep(15.6, 13.4, p.y) * smoothstep(0.30, 0.14, on.z) * max(smoothstep(0.00, 0.18, on.x), smoothstep(-0.15, -0.34, on.z));
      float rem   = max(0.0, 1.0 - mNeck - mSMA - mSMV);
      float antFrac = smoothstep(-0.16, 0.22, on.z);
      float mAnt  = rem * antFrac;
      float mPost = rem * (1.0 - antFrac);

      // 1. ANTERIOR SURFACE (Region 5): Plump cobblestone pancreatic lobules + glistening serosal sheen
      float hAnt = 0.0;
      vec3 colAnt = col;
      if(mAnt > 0.01){
        vec2 vor = voronoiLobules(p * 0.24 + vec3(0.4, 1.1, -0.3));
        float septa = smoothstep(0.02, 0.34, vor.y);
        float dome = pow(clamp(1.0 - vor.x * 0.72, 0.0, 1.0), 1.35) * (0.35 + 0.65 * septa);
        float micro = vnoise(p * 1.4) * 0.10;
        hAnt = dome * 1.25 + micro;
        colAnt = mix(col * vec3(0.74, 0.69, 0.65), col * vec3(1.09, 1.06, 1.01), septa);
        colAnt *= (0.94 + 0.10 * dome);
      }

      // 2. SMV GROOVE (Region 2): Smooth, concave matte-silky vascular trough
      float hSMV = 0.0;
      vec3 colSMV = col;
      if(mSMV > 0.01){
        float trough = 0.08 * sin(p.y * 0.35) + 0.06 * vnoise(vec3(p.x * 0.45, p.y * 0.18, p.z * 0.45));
        hSMV = trough;
        // Subtle venous-bed concave tint & smooth trough darkening (clear visual contrast vs cobblestone Anterior & ragged SMA!)
        colSMV = mix(col * 0.80, vec3(0.64, 0.43, 0.37), 0.26);
      }

      // 3. SMA / UNCINATE MARGIN (Region 3): Rough, craggy, shredded fibro-fatty dissected tissue
      float hSMA = 0.0;
      vec3 colSMA = col;
      if(mSMA > 0.01){
        float r1 = 1.0 - abs(vnoise(p * 0.78 + vec3(2.3, -1.7, 0.8)) * 2.0 - 1.0);
        float r2 = 1.0 - abs(vnoise(p * 1.75 + vec3(-4.1, 3.2, 1.9)) * 2.0 - 1.0);
        float r3 = vnoise(p * 3.8 + vec3(1.1, 5.4, -2.2));
        float crag = r1 * 0.52 + r2 * 0.38 + r3 * 0.26;
        float strands = pow(clamp(r1 * r2, 0.0, 1.0), 2.0);
        hSMA = crag * 1.45 + strands * 0.45;
        vec3 deepCrevice = col * vec3(0.50, 0.44, 0.40);
        vec3 rawTissue   = col * vec3(0.96, 0.88, 0.78);
        vec3 fibStrand   = vec3(0.94, 0.89, 0.79);
        colSMA = mix(deepCrevice, rawTissue, smoothstep(0.22, 0.86, crag));
        colSMA = mix(colSMA, fibStrand, strands * 0.52);
      }

      // 4. POSTERIOR SURFACE (Region 1): Smooth, taut, flat fibrous retroperitoneal sheet
      float hPost = 0.0;
      vec3 colPost = col;
      if(mPost > 0.01){
        float fascia = vnoise(vec3(p.x * 0.30, p.y * 0.62, p.z * 0.30));
        float stria  = 0.5 + 0.5 * sin(p.y * 0.85 + p.x * 0.25 + fascia * 2.2);
        hPost = fascia * 0.24 + stria * 0.08;
        colPost = mix(col * 0.90, vec3(0.84, 0.76, 0.66), 0.16 + 0.08 * stria);
      }

      // 5. PANCREATIC NECK TRANSECTION (Region 4): Flat pale cut-parenchyma face + central Main Pancreatic Duct lumen!
      float hNeck = 0.0;
      vec3 colNeck = col;
      if(mNeck > 0.01){
        vec2 nv = voronoiLobules(p * 0.42 + vec3(0.0, 2.0, -1.5));
        float cutLob = smoothstep(0.02, 0.28, nv.y);
        colNeck = mix(col * vec3(0.88, 0.82, 0.72), vec3(0.96, 0.89, 0.76), 0.34 + 0.22 * cutLob);
        hNeck = cutLob * 0.22;
        // Recessed round Main Pancreatic Duct (MPD) orifice aligned to Duct neck tip (y=9.62, z=2.76)
        float dDuct = length(p.yz - vec2(9.62, 2.76));
        float wallRing = smoothstep(2.65, 2.15, dDuct) * smoothstep(1.15, 1.58, dDuct);
        float lumen    = smoothstep(1.58, 1.10, dDuct);
        colNeck = mix(colNeck, vec3(0.84, 0.81, 0.74), wallRing * 0.82);
        colNeck = mix(colNeck, vec3(0.14, 0.22, 0.25), lumen * 0.94);
        hNeck = mix(hNeck, hNeck + 0.28, wallRing);
        hNeck = mix(hNeck, -0.65, lumen);
      }

      col     = colAnt * mAnt + colSMV * mSMV + colSMA * mSMA + colPost * mPost + colNeck * mNeck;
      bumpH   = hAnt * mAnt + hSMV * mSMV + hSMA * mSMA + hPost * mPost + hNeck * mNeck;
      bumpAmp = 0.48 * mAnt + 0.14 * mSMV + 1.05 * mSMA + 0.18 * mPost + 0.26 * mNeck;
      specAmt = 0.34 * mAnt + 0.22 * mSMV + 0.04 * mSMA + 0.17 * mPost + 0.12 * mNeck;
      specPow = 34.0 * mAnt + 20.0 * mSMV + 10.0 * mSMA + 22.0 * mPost + 16.0 * mNeck;
      // Subtle concave shadow lip where the SMV trough meets adjacent head margins
      aoMul   = 1.0 - 0.10 * mSMV;
    } else if(uMatKind == 2){
      // Pancreatic Body/Tail: same soft cobblestone lobules as Head Anterior!
      vec2 vor = voronoiLobules(p * 0.24 + vec3(0.4, 1.1, -0.3));
      float septa = smoothstep(0.02, 0.34, vor.y);
      float dome = pow(clamp(1.0 - vor.x * 0.72, 0.0, 1.0), 1.35) * (0.35 + 0.65 * septa);
      col = mix(col * vec3(0.75, 0.70, 0.66), col * vec3(1.08, 1.05, 1.00), septa);
      bumpH = dome * 1.15;
      bumpAmp = 0.44;
      specAmt = 0.30;
      specPow = 32.0;
    } else if(uMatKind == 3){
      // Duodenum / Classical Bowel C-loop: transverse circular serosal folds + recessed mucosal plicae inside open lumens!
      float ang = atan(p.y + 4.0, p.x + 22.0);
      float nWob = vnoise(p * 0.22) * 1.9;
      float fold = 0.5 + 0.5 * sin(ang * 28.0 + nWob);
      float fine = vnoise(p * 0.95);
      if(gl_FrontFacing){
        col = mix(col * 0.90, col * 1.07, fold * 0.75 + fine * 0.25);
        bumpH = fold * 0.52 + fine * 0.16;
        bumpAmp = 0.28;
        specAmt = 0.32;
        specPow = 30.0;
      } else {
        // Inside the open tubular proximal & distal bowel ends: mucosal plicae circulares & lumen depth shading!
        float mucFold = 0.5 + 0.5 * sin(ang * 42.0 + nWob * 1.3);
        col = mix(col * vec3(0.56, 0.46, 0.48), col * vec3(0.84, 0.72, 0.72), mucFold);
        bumpH = mucFold * 0.65;
        bumpAmp = 0.42;
        specAmt = 0.18;
        specPow = 18.0;
      }
    } else if(uMatKind == 4){
      // Spleen: glossy deep-plum capsule with subtle mottled surface
      float mottle = vnoise(p * 0.35);
      col *= (0.90 + 0.18 * mottle);
      bumpH = mottle * 0.22;
      bumpAmp = 0.14;
      specAmt = 0.38;
      specPow = 42.0;
    }

    // Screen-space derivative bump-normal perturbation (zero UV distortion, 60fps single-eval!)
    if(bumpAmp > 0.001){
      vec3 dPosX = dFdx(vViewPos);
      vec3 dPosY = dFdy(vViewPos);
      vec3 r1 = cross(dPosY, N);
      vec3 r2 = cross(N, dPosX);
      float det = dot(dPosX, r1);
      if(abs(det) > 1e-5){
        vec3 surfGrad = sign(det) * (dFdx(bumpH) * r1 + dFdy(bumpH) * r2);
        N = normalize(abs(det) * N - bumpAmp * 0.26 * surfGrad);
      }
    }

    float L = -0.42*N.x + 0.56*N.y + 0.71*N.z;
    float spec = max(0.0, -0.23*N.x + 0.30*N.y + 0.924*N.z);
    float rim = pow(1.0 - abs(N.z), 3.0);
    float shade = vLight * aoMul * (0.55 + 0.55 * max(-0.42, L) + specAmt * pow(spec, specPow) + 0.12 * rim);

    // Apply departmental ink dyes OVER the sculpted bump texture (preserving cobble vs ragged SMA vs smooth SMV!)
    if(rid >= 1 && rid <= 6){
      if(uInkActive[rid] > 0.5){
        float inkMix = (rid == 3) ? 0.78 : 0.72;
        col = mix(col, uInkColors[rid], inkMix);
      } else if(uShowRegions == 1){
        float edge = fract((vLocalPos.x + vLocalPos.y + vLocalPos.z) * 0.25);
        col = mix(col, vec3(0.95, 0.98, 0.98), rid == uHighlightRegion ? 0.35 : 0.07 * step(0.86, edge));
      }
      if(rid == uHighlightRegion){
        col = mix(col, vec3(0.66, 0.96, 0.85), 0.32);
      }
    }
    if(uPattern == 1) col *= (1.0 - 0.22 * step(0.72, fract((vLocalPos.x + vLocalPos.y - vLocalPos.z) * 0.35)));
    else if(uPattern == 2) col *= (1.0 - 0.20 * step(0.68, fract(vLocalPos.x * 0.38)));
    else if(uPattern == 3) col *= (1.0 - 0.20 * step(0.68, fract((vLocalPos.y + vLocalPos.z) * 0.35)));

    // Highlight reconstructed slab plane inside Top-Right PiP window!
    if(uHighlightSlab == 1 && cAxis >= uHighlightSlabRange.x && cAxis <= uHighlightSlabRange.y){
      col = mix(col, vec3(0.58, 1.0, 0.69), 0.55);
      shade = max(shade, 0.95);
    }

    float grain = (uMatKind == 0) ? (0.025 * sin(vLocalPos.x * 3.1 + vLocalPos.y * 2.7 + vLocalPos.z * 3.9)) : 0.0;
    if(uPieceHighlight == 1) col = mix(col, vec3(0.58, 0.98, 0.88), 0.20);
    float baseAlpha = uAlpha < 0.99 ? clamp(uAlpha + 0.36 * pow(1.0 - abs(N.z), 2.0), 0.14, 0.78) : 1.0;
    fragColor = vec4(col * (shade + grain), baseAlpha * uPieceAlpha);
  }`;

  const pickFS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vLocalPos;
  in float vRegion;
  uniform int uMeshId;
  uniform int uPickPieceId;
  uniform int uClipMode;
  uniform int uClipAxis;
  uniform float uClipVal;
  uniform int uSlabOnly;
  uniform vec2 uSlabRange;
  out vec4 fragColor;
  void main(){
    float coord = (uClipAxis == 0) ? vLocalPos.y : vLocalPos.x;
    if(uSlabOnly == 1){
      if(coord < uSlabRange.x || coord > uSlabRange.y) discard;
    } else if(uClipMode != 0){
      if(uClipMode == 1 && coord < uClipVal) discard;
      if(uClipMode == -1 && coord > uClipVal) discard;
    }
    fragColor = vec4(float(uMeshId)/255.0, float(int(floor(vRegion + 0.5)))/255.0, float(uPickPieceId)/255.0, 1.0);
  }`;

  const quadVS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec2 aUV;
  uniform vec3 uCentre;
  uniform mat3 uViewRot;
  uniform vec2 uViewport;
  uniform float uZoomScale;
  uniform vec2 uPan;
  out vec2 vUV;
  void main(){
    vUV = aUV;
    vec3 vp = uViewRot * (aPos - uCentre);
    gl_Position = vec4((vp.x * uZoomScale + uPan.x) / (uViewport.x * 0.5), (vp.y * uZoomScale + uPan.y) / (uViewport.y * 0.5), -vp.z / 520.0, 1.0);
  }`;

  const quadFS = `#version 300 es
  precision highp float;
  in vec2 vUV;
  uniform sampler2D uTex;
  uniform float uShade;
  uniform float uQuadAlpha;
  out vec4 fragColor;
  void main(){
    vec4 tex = texture(uTex, vUV);
    if(tex.a < 0.5) discard;
    fragColor = vec4(tex.rgb * uShade, uQuadAlpha);
  }`;

  const flatVS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  uniform vec3 uCentre;
  uniform mat3 uViewRot;
  uniform vec2 uViewport;
  uniform float uZoomScale;
  uniform vec2 uPan;
  void main(){
    vec3 vp = uViewRot * (aPos - uCentre);
    gl_Position = vec4((vp.x * uZoomScale + uPan.x) / (uViewport.x * 0.5), (vp.y * uZoomScale + uPan.y) / (uViewport.y * 0.5), -vp.z / 520.0 - 0.0006, 1.0);
  }`;

  const flatFS = `#version 300 es
  precision highp float;
  uniform vec4 uColor;
  out vec4 fragColor;
  void main(){ fragColor = uColor; }`;

  // Shaded 3D Metallic PM40 Knife, Bench Cradle & Ink Bottles Shader (supports world-space AND fixed camera-space bench props!)
  const knifeVS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aNorm;
  layout(location=2) in vec3 aCol;
  uniform vec3 uCentre;
  uniform mat3 uViewRot;
  uniform vec2 uViewport;
  uniform float uZoomScale;
  uniform vec2 uPan;
  uniform vec3 uKnifePos;
  uniform mat3 uKnifeRot;
  uniform float uKnifeScale;
  uniform int uFixedSpace;
  uniform float uFixedScale;
  out vec3 vViewNorm;
  out vec3 vCol;
  void main(){
    vec3 rotPos = uKnifeRot * (aPos * uKnifeScale);
    vec3 rotNorm = normalize(uKnifeRot * aNorm);
    vec3 vp;
    if(uFixedSpace == 1){
      // Anchored in fixed 3D bench space (stays put while user rotates/zooms/pans the specimen!)
      vp = uKnifePos + rotPos;
      vViewNorm = rotNorm;
      vCol = aCol;
      gl_Position = vec4((vp.x * uFixedScale) / (uViewport.x * 0.5), (vp.y * uFixedScale) / (uViewport.y * 0.5), -vp.z / 520.0 - 0.18, 1.0);
    } else {
      vec3 worldPos = uKnifePos + rotPos;
      vp = uViewRot * (worldPos - uCentre);
      vViewNorm = normalize(uViewRot * rotNorm);
      vCol = aCol;
      gl_Position = vec4((vp.x * uZoomScale + uPan.x) / (uViewport.x * 0.5), (vp.y * uZoomScale + uPan.y) / (uViewport.y * 0.5), -vp.z / 520.0 - 0.0012, 1.0);
    }
  }`;

  const knifeFS = `#version 300 es
  precision highp float;
  in vec3 vViewNorm;
  in vec3 vCol;
  uniform float uAlpha;
  uniform vec3 uMulColor;
  uniform vec3 uTint;
  uniform float uTintAmt;
  out vec4 fragColor;
  void main(){
    vec3 N = normalize(vViewNorm);
    if(!gl_FrontFacing) N = -N;
    float L1 = max(0.0, dot(N, normalize(vec3(-0.38, 0.62, 0.68))));
    float L2 = max(0.0, dot(N, normalize(vec3(0.55, -0.35, 0.75))));
    vec3 H = normalize(vec3(-0.22, 0.35, 0.91));
    float spec = pow(max(0.0, dot(N, H)), 38.0);
    float rim = pow(1.0 - abs(N.z), 2.4);
    vec3 baseCol = vCol * uMulColor;
    float isMetal = smoothstep(0.45, 0.82, max(baseCol.r, max(baseCol.g, baseCol.b)));
    vec3 lit = baseCol * (0.44 + 0.52 * L1 + 0.22 * L2) + vec3(0.96, 0.99, 1.0) * spec * (0.34 + 0.54 * isMetal) + vec3(0.45, 0.94, 0.84) * rim * (0.14 + 0.28 * uTintAmt);
    lit = mix(lit, uTint, uTintAmt * 0.34);
    fragColor = vec4(lit, uAlpha);
  }`;

  const knifePickFS = `#version 300 es
  precision highp float;
  precision highp int;
  uniform int uPickPieceId;
  out vec4 fragColor;
  void main(){
    fragColor = vec4(0.0, 0.0, float(uPickPieceId) / 255.0, 1.0);
  }`;

  const progMesh = link(meshVS, meshFS);
  const progPick = link(meshVS, pickFS);
  const progQuad = link(quadVS, quadFS);
  const progFlat = link(flatVS, flatFS);
  const progKnife = link(knifeVS, knifeFS);
  const progKnifePick = link(knifeVS, knifePickFS);

  // Helper: build flat-shaded 3D geometry buffers (positions + face normals + vertex colours) for PM40 Knife & Cradle!
  function buildColoredGeometryVao(buildFn) {
    const pos = [], norm = [], col = [];
    const pushTri = (a, b, c, rgb) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      pos.push(...a, ...b, ...c);
      norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      col.push(...rgb, ...rgb, ...rgb);
    };
    const pushQuad = (a, b, c, d, rgb) => { pushTri(a, b, c, rgb); pushTri(a, c, d, rgb); };
    const pushBox = (x0, x1, y0, y1, z0, z1, rgb) => {
      const p000=[x0,y0,z0], p100=[x1,y0,z0], p110=[x1,y1,z0], p010=[x0,y1,z0];
      const p001=[x0,y0,z1], p101=[x1,y0,z1], p111=[x1,y1,z1], p011=[x0,y1,z1];
      pushQuad(p001, p101, p111, p011, rgb); // +Z
      pushQuad(p100, p000, p010, p110, rgb); // -Z
      pushQuad(p011, p111, p110, p010, rgb); // +Y
      pushQuad(p000, p100, p101, p001, rgb); // -Y
      pushQuad(p101, p100, p110, p111, rgb); // +X
      pushQuad(p000, p001, p011, p010, rgb); // -X
    };
    buildFn({ pushTri, pushQuad, pushBox });
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bind = (loc, arr) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    };
    bind(0, pos); bind(1, norm); bind(2, col);
    gl.bindVertexArray(null);
    return { vao, count: pos.length / 3 };
  }

  // Procedural 3D PM40 Macro-Trimming Knife (local origin = blade center, blade flat in X-Z, sharp cutting edge facing -Z!)
  const knifeVao = buildColoredGeometryVao(({ pushTri, pushQuad, pushBox }) => {
    const steel = [0.86, 0.91, 0.96];
    const bevel = [0.97, 0.99, 1.00];
    const spineCol = [0.68, 0.74, 0.80];
    const clamp = [0.52, 0.60, 0.67];
    const handle = [0.16, 0.22, 0.28];
    const grip = [0.24, 0.32, 0.39];
    const tealBand = [0.10, 0.76, 0.68];
    const endCap = [0.66, 0.72, 0.78];

    // 1. Tapered stainless steel PM40 blade body (x: -38..+35, z: -3.2..+5.0, thickness ±0.65mm)
    // Plus razor bevel edge (z: -5.4..-3.2, tapering down to sharp 0.08mm cutting edge at z = -5.4!)
    const xTip = -38, xHeel = 35;
    const zEdge = -5.4, zBevel = -3.0, zSpine = 4.8;
    const yThick = 0.62, yEdge = 0.06;
    // Top & bottom flat blade faces
    pushQuad([xTip + 5, yThick, zBevel], [xHeel, yThick, zBevel], [xHeel, yThick, zSpine], [xTip, yThick, zSpine], steel);
    pushQuad([xTip, -yThick, zSpine], [xHeel, -yThick, zSpine], [xHeel, -yThick, zBevel], [xTip + 5, -yThick, zBevel], steel);
    // Top & bottom razor bevels (brighter metallic gleam along cutting edge!)
    pushQuad([xTip + 7, yEdge, zEdge], [xHeel, yEdge, zEdge], [xHeel, yThick, zBevel], [xTip + 5, yThick, zBevel], bevel);
    pushQuad([xTip + 5, -yThick, zBevel], [xHeel, -yThick, zBevel], [xHeel, -yEdge, zEdge], [xTip + 7, -yEdge, zEdge], bevel);
    // Front razor edge & back spine
    pushQuad([xTip + 7, -yEdge, zEdge], [xHeel, -yEdge, zEdge], [xHeel, yEdge, zEdge], [xTip + 7, yEdge, zEdge], bevel);
    pushQuad([xTip, yThick, zSpine], [xHeel, yThick, zSpine], [xHeel, -yThick, zSpine], [xTip, -yThick, zSpine], spineCol);
    // Angled blade tip
    pushQuad([xTip, -yThick, zSpine], [xTip + 5, -yThick, zBevel], [xTip + 5, yThick, zBevel], [xTip, yThick, zSpine], spineCol);
    pushQuad([xTip + 5, -yThick, zBevel], [xTip + 7, -yEdge, zEdge], [xTip + 7, yEdge, zEdge], [xTip + 5, yThick, zBevel], bevel);

    // 2. PM40 blade clamp collar & locking screw
    pushBox(34, 44, -2.0, 2.0, -5.2, 5.4, clamp);
    pushBox(37.5, 40.5, 1.8, 2.7, -1.5, 1.5, [0.22, 0.28, 0.34]);
    pushBox(37.5, 40.5, -2.7, -1.8, -1.5, 1.5, [0.22, 0.28, 0.34]);

    // 3. Clinical teal accent ring
    pushBox(44, 47.5, -3.1, 3.1, -5.8, 5.8, tealBand);

    // 4. Ergonomic contoured handle with tactile grip ribs
    pushBox(47.5, 92, -3.3, 3.3, -6.0, 6.0, handle);
    for (let rx = 52; rx <= 68; rx += 4) {
      pushBox(rx, rx + 1.6, -3.65, 3.65, -6.25, 6.25, grip);
    }
    // Brushed metallic pommel cap
    pushBox(92, 96, -2.9, 2.9, -5.4, 5.4, endCap);
  });

  // Procedural 3D Magnetic Bench Cradle (sits on board so user clearly sees where to pick up & set down the knife!)
  const cradleVao = buildColoredGeometryVao(({ pushBox }) => {
    const base = [0.09, 0.18, 0.24];
    const lip = [0.16, 0.32, 0.39];
    const mag = [0.12, 0.82, 0.72];
    // Flat magnetic bench pad
    pushBox(-42, 98, -7.8, -4.6, -11, 11, base);
    // Front & rear beveled rest rails
    pushBox(-42, 98, -4.6, -3.4, 8.2, 11, lip);
    pushBox(-42, 98, -4.6, -3.4, -11, -8.2, lip);
    // Glowing clinical teal magnetic strip inlays
    pushBox(-34, 28, -4.65, -4.15, -3.2, 3.2, mag);
    pushBox(46, 86, -4.65, -4.15, -3.8, 3.8, mag);
  });

  // Procedural 3D Pathology Tissue-Dye Ink Bottles (Davidson-style lab bottles for 01 Ink!)
  function addLatheRing(pushTri, pushQuad, y0, r0, y1, r1, rgb, segs = 16) {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00 = [c0 * r0, y0, s0 * r0], p10 = [c1 * r0, y0, s1 * r0];
      const p11 = [c1 * r1, y1, s1 * r1], p01 = [c0 * r1, y1, s0 * r1];
      if (r0 < 0.01) pushTri([0, y0, 0], p11, p01, rgb);
      else if (r1 < 0.01) pushTri(p00, p10, [0, y1, 0], rgb);
      else pushQuad(p00, p10, p11, p01, rgb);
    }
  }
  const bottleBodyVao = buildColoredGeometryVao(({ pushTri, pushQuad }) => {
    const w = [0.95, 0.96, 0.97], hi = [1.0, 1.0, 1.0];
    addLatheRing(pushTri, pushQuad, 0, 0, 0, 7.6, w);
    addLatheRing(pushTri, pushQuad, 0, 7.6, 4.2, 8.2, w);
    addLatheRing(pushTri, pushQuad, 4.2, 8.2, 16.5, 8.2, hi);
    addLatheRing(pushTri, pushQuad, 16.5, 8.2, 21.5, 4.4, hi);
    addLatheRing(pushTri, pushQuad, 21.5, 4.4, 24.8, 4.2, w);
    addLatheRing(pushTri, pushQuad, 24.8, 4.2, 24.8, 0, [0.22, 0.26, 0.30]);
  });
  const bottleLabelVao = buildColoredGeometryVao(({ pushTri, pushQuad }) => {
    addLatheRing(pushTri, pushQuad, 6.2, 8.42, 14.2, 8.42, [0.92, 0.96, 0.97]);
    addLatheRing(pushTri, pushQuad, 20.8, 4.65, 22.0, 4.65, [0.76, 0.82, 0.86]);
  });
  const bottleCapVao = buildColoredGeometryVao(({ pushTri, pushQuad }) => {
    const dark = [0.15, 0.20, 0.25], tip = [0.92, 0.95, 0.96];
    addLatheRing(pushTri, pushQuad, 23.6, 4.85, 28.4, 4.75, dark);
    addLatheRing(pushTri, pushQuad, 28.4, 4.75, 29.0, 3.2, dark);
    addLatheRing(pushTri, pushQuad, 29.0, 3.2, 33.4, 1.1, tip);
    addLatheRing(pushTri, pushQuad, 33.4, 1.1, 33.4, 0, tip);
  });
  const bottleTrayVao = buildColoredGeometryVao(({ pushBox }) => {
    pushBox(-60, 60, -2.6, 0.0, -11.5, 11.5, [0.09, 0.18, 0.24]);
    pushBox(-60, 60, 0.0, 1.4, 9.6, 11.5, [0.16, 0.32, 0.39]);
    pushBox(-60, 60, 0.0, 1.4, -11.5, -9.6, [0.16, 0.32, 0.39]);
  });

  const vaos = {};
  for (const [key, m] of Object.entries(meshes)) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bindAttr = (loc, arr, size) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bindAttr(0, m.pos, 3); bindAttr(1, m.norm, 3); bindAttr(2, m.light, 1); bindAttr(3, m.region, 1);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.faces, gl.STATIC_DRAW);
    vaos[key] = { vao, count: m.faces.length };
  }
  gl.bindVertexArray(null);

  const quadVao = gl.createVertexArray();
  gl.bindVertexArray(quadVao);
  const quadPosBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const quadUvBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadUvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const flatVao = gl.createVertexArray();
  gl.bindVertexArray(flatVao);
  const flatPosBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, flatPosBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const cutTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, cutTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // Dedicated per-slice WebGL textures so every stowed slice & board-reconstructed piece shows its own true cut face!
  const sliceTexMap = new Map();
  function uploadSliceTexture(sliceId, sourceCanvas) {
    if (!sliceId || !sourceCanvas) return;
    let t = sliceTexMap.get(sliceId);
    if (!t) {
      t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      sliceTexMap.set(sliceId, t);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, t);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
  }
  function clearSliceTextures() {
    for (const t of sliceTexMap.values()) gl.deleteTexture(t);
    sliceTexMap.clear();
  }

  const pickFbo = gl.createFramebuffer(), pickTex = gl.createTexture(), pickDepth = gl.createRenderbuffer();
  let pickW = 1, pickH = 1;
  function ensurePickFbo(w, h) {
    if (w === pickW && h === pickH) return;
    pickW = Math.max(1, w); pickH = Math.max(1, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickFbo);
    gl.bindTexture(gl.TEXTURE_2D, pickTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pickW, pickH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pickTex, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, pickDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, pickW, pickH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, pickDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function uploadCutTexture(sourceCanvas) {
    gl.bindTexture(gl.TEXTURE_2D, cutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
  }

  function makeViewRotMatrix(yaw, pitch) {
    const A = Math.cos(yaw), B = Math.sin(yaw), C = Math.cos(pitch), D = Math.sin(pitch);
    return new Float32Array([A, B * D, -B * C, 0, C, D, B, -A * D, A * C]);
  }

  function drawScene(params) {
    const {
      W, H, yaw, pitch, centre, zoomScale, pan,
      drawList, partsOffset, lesionScale,
      overlayOn, inkHexMap, highlightRegion, showRegions,
      activeSlice, singleCut, splitGapMm, faceFadeA, faceFadeB, isolatePiece, parallelSlice, parallelPieces,
      removedSlabs, flyingSlab, boardPieces, highlightSlabRange, reconstructedMode,
      knifePreview, knife3D, bottles3D, specimenTransform, shaveRings, flyingWafer, committedSliceRings, explodeGuides,
      blocks, activeBlockDraft, selectedBlockId,
    } = params;
    const alphaA = faceFadeA !== undefined ? faceFadeA : 1.0;
    const alphaB = faceFadeB !== undefined ? faceFadeB : 1.0;

    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const rot = makeViewRotMatrix(yaw, pitch);
    const inkCols = new Float32Array(7 * 3);
    const inkAct = new Float32Array(7);
    for (let id = 1; id <= 6; id++) {
      if (inkHexMap[id]) {
        const rgb = hexToRgb01(inkHexMap[id]);
        inkCols[id * 3] = rgb[0]; inkCols[id * 3 + 1] = rgb[1]; inkCols[id * 3 + 2] = rgb[2];
        inkAct[id] = 1;
      }
    }

    // Prepare permanently removed slab array (max 12) for clean rigid slab removal
    // Stowed slices are ALWAYS discarded on the main board unless explicitly reconstructed via boardPieces or PiP!
    const remArr = new Float32Array(24);
    const activeRem = (!reconstructedMode && !parallelSlice && !(boardPieces && boardPieces.length) && removedSlabs && removedSlabs.length) ? removedSlabs.slice(0, 12) : [];
    const remAxisIdx = activeRem.length && activeRem[0].axis === 'sagittal' ? 1 : 0;
    for (let i = 0; i < activeRem.length; i++) {
      remArr[i * 2] = activeRem[i].lo;
      remArr[i * 2 + 1] = activeRem[i].hi;
    }

    const bindMeshCommon = (prog) => {
      gl.useProgram(prog);
      gl.uniform3fv(gl.getUniformLocation(prog, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(prog, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(prog, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(prog, 'uPan'), pan);
      const spScale = (!reconstructedMode && specimenTransform && specimenTransform.scale) || [1, 1, 1];
      const spDropY = (!reconstructedMode && specimenTransform && specimenTransform.dropY) || 0;
      const locSc = gl.getUniformLocation(prog, 'uSpecScale');
      if (locSc) gl.uniform3fv(locSc, spScale);
      const locDy = gl.getUniformLocation(prog, 'uSpecDropY');
      if (locDy) gl.uniform1f(locDy, spDropY);
      const locRC = gl.getUniformLocation(prog, 'uRemovedCount');
      if (locRC) {
        gl.uniform1i(locRC, activeRem.length);
        gl.uniform1i(gl.getUniformLocation(prog, 'uRemovedAxis'), remAxisIdx);
        gl.uniform2fv(gl.getUniformLocation(prog, 'uRemovedSlabs'), remArr);
      }
    };

    const drawOneMesh = (key, alpha, clipMode, clipAxis, clipVal, pieceShift, slabOnly = 0, slabRange = [0, 0], pieceScale = 1, piecePivot = [0, 0, 0], pieceAlpha = 1.0, pieceHighlight = 0) => {
      const m = meshes[key];
      const pat = key === 'Lesion' ? 1 : (key === 'Duct' || key === 'TailDuct') ? 2 : key === 'CBD' ? 3 : 0;
      const matKind = key === 'Head' ? 1 : key === 'Body' ? 2 : (key === 'Duodenum' || key === 'Classical') ? 3 : key === 'Spleen' ? 4 : 0;
      gl.uniform3fv(gl.getUniformLocation(progMesh, 'uOffset'), partsOffset[key]);
      gl.uniform1f(gl.getUniformLocation(progMesh, 'uScaleMesh'), key === 'Lesion' ? lesionScale : 1);
      gl.uniform3fv(gl.getUniformLocation(progMesh, 'uPieceShift'), pieceShift);
      gl.uniform1f(gl.getUniformLocation(progMesh, 'uPieceScale'), pieceScale);
      gl.uniform3fv(gl.getUniformLocation(progMesh, 'uPiecePivot'), piecePivot);
      gl.uniform3fv(gl.getUniformLocation(progMesh, 'uColor'), m.rgb);
      gl.uniform1f(gl.getUniformLocation(progMesh, 'uAlpha'), alpha);
      gl.uniform1f(gl.getUniformLocation(progMesh, 'uPieceAlpha'), pieceAlpha);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uPieceHighlight'), pieceHighlight);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uPattern'), pat);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uMatKind'), matKind);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uClipMode'), clipMode);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uClipAxis'), clipAxis);
      gl.uniform1f(gl.getUniformLocation(progMesh, 'uClipVal'), clipVal);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uSlabOnly'), slabOnly);
      gl.uniform2fv(gl.getUniformLocation(progMesh, 'uSlabRange'), slabRange);
      gl.bindVertexArray(vaos[key].vao);
      gl.drawElements(gl.TRIANGLES, vaos[key].count, gl.UNSIGNED_SHORT, 0);
    };

    const pieces = [];
    if (reconstructedMode) {
      pieces.push({ id: 'recon', clipMode: 0, clipAxis: highlightSlabRange ? (highlightSlabRange.axis === 'sagittal' ? 1 : 0) : 0, clipVal: 0, shift: [0, 0, 0], slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: 1 });
    } else if (parallelPieces && parallelPieces.length) {
      // ANIMATED PARALLEL SLICE THIN-CUT: separates into 2 wafers and sends departing slice out to join main board!
      for (const pp of parallelPieces) pieces.push(Object.assign({ alpha: 1 }, pp));
    } else if (parallelSlice && parallelSlice.data) {
      // PARALLEL DIMENSION SLICE STAGE: single carved bread-slice slab centered cleanly with BOTH Face A & Face B completely unobstructed!
      const ax = parallelSlice.axis === 'axial' ? 0 : 1;
      const centerShift = ax === 0 ? [0, centre[1] - parallelSlice.cutVal, 0] : [centre[0] - parallelSlice.cutVal, 0, 0];
      pieces.push({ id: 'PARALLEL', clipMode: 0, clipAxis: ax, clipVal: parallelSlice.cutVal, shift: centerShift, slabOnly: 1, slabRange: [parallelSlice.lo, parallelSlice.hi], scale: 1, pivot: [0, 0, 0], alpha: 1 });
    } else if (boardPieces && boardPieces.length) {
      // RECONSTRUCTED BOARD VIEW ("Move slices to board"): pulls all stowed slices back with clean separation distance!
      for (const bp of boardPieces) pieces.push(Object.assign({ alpha: 1 }, bp));
    } else if (flyingSlab) {
      // CLEAN SAME-PLANE 3-OBJECT ASTROBOT SEPARATION (with smooth Face A / Face B zoom-fade!)
      const ax = flyingSlab.axis === 'axial' ? 0 : 1;
      const g = flyingSlab.stumpGap;
      const shiftA = ax === 0 ? [0, g, 0] : [g, 0, 0];
      const shiftB = ax === 0 ? [0, -g, 0] : [-g, 0, 0];
      pieces.push({ id: 'A', clipMode: 1, clipAxis: ax, clipVal: flyingSlab.hi, shift: shiftA, slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: alphaA });
      pieces.push({ id: 'B', clipMode: -1, clipAxis: ax, clipVal: flyingSlab.lo, shift: shiftB, slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: alphaB });
      pieces.push({ id: 'SLAB', clipMode: 0, clipAxis: ax, clipVal: flyingSlab.cutVal, shift: flyingSlab.slabShift, slabOnly: 1, slabRange: [flyingSlab.lo, flyingSlab.hi], scale: flyingSlab.slabScale, pivot: flyingSlab.pivot, alpha: 1 });
    } else if (singleCut && singleCut.data) {
      // SINGLE KNIFE CUT (1st cut produces 2 halves with NO loose slice yet + Face A/B zoom-fade!)
      const ax = singleCut.axis === 'axial' ? 0 : 1;
      const g = singleCut.gap || splitGapMm;
      const shiftA = ax === 0 ? [0, g, 0] : [g, 0, 0];
      const shiftB = ax === 0 ? [0, -g, 0] : [-g, 0, 0];
      pieces.push({ id: 'A', clipMode: 1, clipAxis: ax, clipVal: singleCut.coord, shift: shiftA, slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: alphaA });
      pieces.push({ id: 'B', clipMode: -1, clipAxis: ax, clipVal: singleCut.coord, shift: shiftB, slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: alphaB });
    } else if (activeSlice && activeSlice.data) {
      // Rigid same-plane split (both halves stay cleanly on the exact same plane!)
      const axisIdx = activeSlice.axis === 'axial' ? 0 : 1;
      const g = splitGapMm;
      const shiftA = axisIdx === 0 ? [0, g, 0] : [g, 0, 0];
      const shiftB = axisIdx === 0 ? [0, -g, 0] : [-g, 0, 0];
      const cutHi = activeSlice.hi !== undefined ? activeSlice.hi : activeSlice.cutVal;
      const cutLo = activeSlice.lo !== undefined ? activeSlice.lo : activeSlice.cutVal;
      pieces.push({ id: 'A', clipMode: 1, clipAxis: axisIdx, clipVal: cutHi, shift: shiftA, slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: alphaA });
      pieces.push({ id: 'B', clipMode: -1, clipAxis: axisIdx, clipVal: cutLo, shift: shiftB, slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: alphaB });
    } else {
      // Remaining specimen: stowed slices are permanently absent until "Move slices to board" is pressed!
      pieces.push({ id: 'intact', clipMode: 0, clipAxis: 0, clipVal: 0, shift: [0, 0, 0], slabOnly: 0, slabRange: [0, 0], scale: 1, pivot: [0, 0, 0], alpha: 1 });
    }

    const internalKeys = new Set(['CBD', 'Duct', 'TailDuct', 'Lesion']);
    const outerKeys = drawList.filter(k => !internalKeys.has(k));
    const innerKeys = drawList.filter(k => internalKeys.has(k));

    bindMeshCommon(progMesh);
    gl.uniform3fv(gl.getUniformLocation(progMesh, 'uInkColors'), inkCols);
    gl.uniform1fv(gl.getUniformLocation(progMesh, 'uInkActive'), inkAct);
    gl.uniform1i(gl.getUniformLocation(progMesh, 'uHighlightRegion'), highlightRegion || 0);
    gl.uniform1i(gl.getUniformLocation(progMesh, 'uShowRegions'), showRegions ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(progMesh, 'uHighlightSlab'), highlightSlabRange ? 1 : 0);
    gl.uniform2fv(gl.getUniformLocation(progMesh, 'uHighlightSlabRange'), highlightSlabRange ? [highlightSlabRange.lo, highlightSlabRange.hi] : [0, 0]);

    // Draw opaque pieces first (depthMask=true), then any fading Face A/B pieces transparently (depthMask=false),
    // and skip completely once faded to <= 1.5% opacity (100% transparent)!
    const opaquePieces = pieces.filter(pc => (pc.alpha === undefined ? 1 : pc.alpha) >= 0.985);
    const fadingPieces = pieces.filter(pc => {
      const a = pc.alpha === undefined ? 1 : pc.alpha;
      return a > 0.015 && a < 0.985;
    });

    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    for (const pc of opaquePieces) {
      const hl = pc.highlight ? 1 : 0;
      if (overlayOn) {
        for (const key of innerKeys) drawOneMesh(key, 1.0, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, 1.0, hl);
      } else {
        for (const key of outerKeys) drawOneMesh(key, 1.0, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, 1.0, hl);
        if (innerKeys.includes('CBD')) drawOneMesh('CBD', 1.0, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, 1.0, hl);
      }
    }

    // Cut-face textured quads (100% rigid coordinates matching the meshes — zero misalignment!)
    const quadSlice = (parallelSlice && parallelSlice.data) ? parallelSlice
      : (flyingSlab && flyingSlab.data) ? flyingSlab
      : (!reconstructedMode && singleCut && singleCut.data) ? singleCut
      : (!reconstructedMode && activeSlice && activeSlice.data ? activeSlice : null);
    const hasBoardCaps = Boolean(!reconstructedMode && ((parallelPieces && parallelPieces.length) || (!parallelSlice && boardPieces && boardPieces.length)));
    const hasStumpCaps = Boolean(!reconstructedMode && !parallelSlice && !(parallelPieces && parallelPieces.length) && !hasBoardCaps && activeRem.length);

    if (quadSlice || hasBoardCaps || hasStumpCaps) {
      gl.useProgram(progQuad);
      gl.uniform3fv(gl.getUniformLocation(progQuad, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(progQuad, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(progQuad, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(progQuad, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(progQuad, 'uPan'), pan);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(gl.getUniformLocation(progQuad, 'uTex'), 0);
      gl.disable(gl.CULL_FACE);

      const drawCapWithData = (sd, texObj, coordVal, shift, scaleP, pivot, shade, qAlpha = 1.0) => {
        if (!sd || qAlpha <= 0.015) return;
        gl.bindTexture(gl.TEXTURE_2D, texObj || cutTex);
        gl.depthMask(qAlpha >= 0.985);
        const tf = (x, y, z) => [
          pivot[0] + (x - pivot[0]) * scaleP + shift[0],
          pivot[1] + (y - pivot[1]) * scaleP + shift[1],
          pivot[2] + (z - pivot[2]) * scaleP + shift[2],
        ];
        let c0, c1, c2, c3;
        if (sd.axis === 'axial') {
          c0 = tf(sd.uMin, coordVal, sd.vMin); c1 = tf(sd.uMax, coordVal, sd.vMin);
          c2 = tf(sd.uMax, coordVal, sd.vMax); c3 = tf(sd.uMin, coordVal, sd.vMax);
        } else {
          c0 = tf(coordVal, sd.vMin, sd.uMin); c1 = tf(coordVal, sd.vMin, sd.uMax);
          c2 = tf(coordVal, sd.vMax, sd.uMax); c3 = tf(coordVal, sd.vMax, sd.uMin);
        }
        const verts = new Float32Array([...c0, ...c1, ...c2, ...c0, ...c2, ...c3]);
        gl.uniform1f(gl.getUniformLocation(progQuad, 'uShade'), shade);
        gl.uniform1f(gl.getUniformLocation(progQuad, 'uQuadAlpha'), qAlpha);
        gl.bindVertexArray(quadVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.depthMask(true);
      };

      if (hasBoardCaps) {
        // Draw each reconstructed piece's exact cut-face caps with its own cached slice texture!
        for (const pc of pieces) {
          if (pc.caps && pc.caps.length) {
            for (const cap of pc.caps) {
              const tex = (cap.sliceId && sliceTexMap.get(cap.sliceId)) || cutTex;
              drawCapWithData(cap.data, tex, cap.coord, pc.shift, pc.scale, pc.pivot, cap.shade, pc.alpha);
            }
          }
        }
      } else if (quadSlice) {
        const sd = quadSlice.data;
        const qTex = (quadSlice.id && sliceTexMap.get(quadSlice.id)) || cutTex;
        for (const pc of pieces) {
          const qa = pc.alpha === undefined ? 1 : pc.alpha;
          if (qa <= 0.015) continue;
          if (pc.id === 'PARALLEL') {
            drawCapWithData(sd, qTex, parallelSlice.hi + 0.08, pc.shift, 1, [0, 0, 0], 1.0, qa);
            drawCapWithData(sd, qTex, parallelSlice.lo - 0.08, pc.shift, 1, [0, 0, 0], 0.96, qa);
          } else if (pc.id === 'SLAB') {
            drawCapWithData(sd, qTex, flyingSlab.hi + 0.08, pc.shift, pc.scale, pc.pivot, 1.0, qa);
            drawCapWithData(sd, qTex, flyingSlab.lo - 0.08, pc.shift, pc.scale, pc.pivot, 0.94, qa);
          } else if (pc.id === 'A' || pc.id === 'B') {
            const baseC = pc.id === 'A'
              ? (quadSlice.hi !== undefined ? quadSlice.hi : (quadSlice.coord !== undefined ? quadSlice.coord : sd.cutVal))
              : (quadSlice.lo !== undefined ? quadSlice.lo : (quadSlice.coord !== undefined ? quadSlice.coord : sd.cutVal));
            drawCapWithData(sd, qTex, baseC + (pc.id === 'A' ? 0.08 : -0.08), pc.shift, 1, [0, 0, 0], pc.id === 'A' ? 0.96 : 1.0, qa);
          }
        }
      }

      // Cap the exposed cut walls of remaining stumps wherever previously stowed slices were removed (keeps stumps solid!)
      if (hasStumpCaps) {
        const stumpPieces = pieces.filter(pc => (pc.id === 'intact' || pc.id === 'A' || pc.id === 'B') && (pc.alpha === undefined ? 1 : pc.alpha) > 0.015);
        for (const rem of activeRem) {
          if (!rem.data) continue;
          const rTex = (rem.id && sliceTexMap.get(rem.id)) || cutTex;
          for (const pc of stumpPieces) {
            const qa = pc.alpha === undefined ? 1 : pc.alpha;
            const hiVisible = pc.id === 'intact' || (pc.id === 'A' && rem.hi > pc.clipVal + 0.05) || (pc.id === 'B' && rem.hi < pc.clipVal - 0.05);
            const loVisible = pc.id === 'intact' || (pc.id === 'A' && rem.lo > pc.clipVal + 0.05) || (pc.id === 'B' && rem.lo < pc.clipVal - 0.05);
            const hiBlocked = activeRem.some(o => o !== rem && rem.hi > o.lo + 0.05 && rem.hi < o.hi - 0.05);
            const loBlocked = activeRem.some(o => o !== rem && rem.lo > o.lo + 0.05 && rem.lo < o.hi - 0.05);
            if (hiVisible && !hiBlocked) drawCapWithData(rem.data, rTex, rem.hi + 0.06, pc.shift, 1, [0, 0, 0], 0.95, qa);
            if (loVisible && !loBlocked) drawCapWithData(rem.data, rTex, rem.lo - 0.06, pc.shift, 1, [0, 0, 0], 0.98, qa);
          }
        }
      }
    }

    // Draw fading opposite-face pieces smoothly (0.015 < alpha < 0.985) and/or translucent parenchyma overlay
    if (fadingPieces.length || overlayOn) {
      bindMeshCommon(progMesh);
      gl.uniform3fv(gl.getUniformLocation(progMesh, 'uInkColors'), inkCols);
      gl.uniform1fv(gl.getUniformLocation(progMesh, 'uInkActive'), inkAct);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uHighlightRegion'), highlightRegion || 0);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uShowRegions'), showRegions ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(progMesh, 'uHighlightSlab'), highlightSlabRange ? 1 : 0);
      gl.uniform2fv(gl.getUniformLocation(progMesh, 'uHighlightSlabRange'), highlightSlabRange ? [highlightSlabRange.lo, highlightSlabRange.hi] : [0, 0]);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      for (const pc of fadingPieces) {
        const a = pc.alpha;
        const hl = pc.highlight ? 1 : 0;
        // True linear fade across the ENTIRE opposing specimen half (outer + CBD/ducts/tumour) from 1.0 -> 0.0!
        for (const key of outerKeys) drawOneMesh(key, overlayOn ? 0.28 : 1.0, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, a, hl);
        if (overlayOn) {
          for (const key of innerKeys) drawOneMesh(key, 1.0, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, a, hl);
        } else if (innerKeys.includes('CBD')) {
          drawOneMesh('CBD', 1.0, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, a, hl);
        }
      }
      if (overlayOn) {
        for (const pc of opaquePieces) {
          const hl = pc.highlight ? 1 : 0;
          for (const key of outerKeys) drawOneMesh(key, 0.28, pc.clipMode, pc.clipAxis, pc.clipVal, pc.shift, pc.slabOnly, pc.slabRange, pc.scale, pc.pivot, 1.0, hl);
        }
      }
      gl.depthMask(true);
    }

    const drawFlat = (verts, color, mode) => {
      if (!verts || !verts.length) return;
      gl.useProgram(progFlat);
      gl.uniform3fv(gl.getUniformLocation(progFlat, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(progFlat, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(progFlat, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(progFlat, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(progFlat, 'uPan'), pan);
      gl.uniform4fv(gl.getUniformLocation(progFlat, 'uColor'), color);
      gl.bindVertexArray(flatVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, flatPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
      gl.drawArrays(mode, 0, verts.length / 3);
    };

    gl.disable(gl.CULL_FACE);

    // Subtle 3D exploded-view guide lines connecting home -> exploded centroids
    if (explodeGuides && explodeGuides.length) {
      gl.depthMask(false);
      drawFlat(explodeGuides, [0.66, 0.94, 0.85, 0.42], gl.LINES);
      gl.depthMask(true);
    }

    // Draw existing committed serial cut-rings on intact bread-slice overview
    if (!activeSlice && committedSliceRings && committedSliceRings.length) {
      gl.depthMask(false);
      for (const ring of committedSliceRings) {
        drawFlat(ring, [0.55, 0.88, 0.98, 0.72], gl.LINES);
      }
      gl.depthMask(true);
    }

    // Active knife preview plane + far-side exit contour (shifts to warning AMBER if crossing an un-shaved en-face end!)
    if (knifePreview && knifePreview.visible) {
      const { axis, cutVal, bounds, shift, warn } = knifePreview;
      const sx = shift ? shift[0] : 0, sy = shift ? shift[1] : 0, sz = shift ? shift[2] : 0;
      gl.depthMask(false);
      let planeTris, borderLines;
      if (axis === 'axial') {
        const x0 = bounds.xMin + sx, x1 = bounds.xMax + sx, z0 = bounds.zMin + sz, z1 = bounds.zMax + sz, y = cutVal + sy;
        planeTris = new Float32Array([x0,y,z0, x1,y,z0, x1,y,z1, x0,y,z0, x1,y,z1, x0,y,z1]);
        borderLines = new Float32Array([x0,y,z0, x1,y,z0, x1,y,z0, x1,y,z1, x1,y,z1, x0,y,z1, x0,y,z1, x0,y,z0]);
      } else {
        const y0 = bounds.yMin + sy, y1 = bounds.yMax + sy, z0 = bounds.zMin + sz, z1 = bounds.zMax + sz, x = cutVal + sx;
        planeTris = new Float32Array([x,y0,z0, x,y1,z0, x,y1,z1, x,y0,z0, x,y1,z1, x,y0,z1]);
        borderLines = new Float32Array([x,y0,z0, x,y1,z0, x,y1,z0, x,y1,z1, x,y1,z1, x,y0,z1, x,y0,z1, x,y0,z0]);
      }
      drawFlat(planeTris, warn ? [0.98, 0.62, 0.10, 0.28] : [0.32, 0.94, 0.78, 0.22], gl.TRIANGLES);
      drawFlat(borderLines, warn ? [1.0, 0.80, 0.22, 0.98] : [0.66, 0.96, 0.85, 0.92], gl.LINES);
      if (knifePreview.contourLines) {
        let shiftedContour = knifePreview.contourLines;
        if (sx || sy || sz) {
          shiftedContour = new Float32Array(knifePreview.contourLines.length);
          for (let i = 0; i < shiftedContour.length; i += 3) {
            shiftedContour[i] = knifePreview.contourLines[i] + sx;
            shiftedContour[i + 1] = knifePreview.contourLines[i + 1] + sy;
            shiftedContour[i + 2] = knifePreview.contourLines[i + 2] + sz;
          }
        }
        gl.disable(gl.DEPTH_TEST);
        drawFlat(shiftedContour, warn ? [1.0, 0.48, 0.12, 0.65] : [0.98, 0.76, 0.24, 0.45], gl.LINES);
        gl.enable(gl.DEPTH_TEST);
        drawFlat(shiftedContour, warn ? [1.0, 0.86, 0.30, 0.98] : [0.66, 0.98, 0.86, 0.95], gl.LINES);
      }
      gl.depthMask(true);
    }

    // 3D En-Face Shave-Off Rings directly around un-shaved surgical ends in 02 Slice!
    if (shaveRings && shaveRings.length) {
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      for (const ring of shaveRings) {
        if (ring.verts && ring.verts.length) drawFlat(ring.verts, ring.color, gl.LINES);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    // 3D Flying Shaved En-Face Wafer gliding from surgical end down into Block Tray!
    if (flyingWafer && flyingWafer.tris && flyingWafer.tris.length) {
      gl.depthMask(false);
      drawFlat(flyingWafer.tris, flyingWafer.fillColor, gl.TRIANGLES);
      gl.disable(gl.DEPTH_TEST);
      if (flyingWafer.rim) drawFlat(flyingWafer.rim, flyingWafer.rimColor, gl.LINES);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    // 3D Block Prisms on the active slice or parallel slice
    const prismSlice = (parallelSlice && parallelSlice.data) ? parallelSlice : (activeSlice && activeSlice.data ? activeSlice : null);
    if (prismSlice && !reconstructedMode) {
      const renderPrism = (blk, isDraft, isSel) => {
        if (blk.sliceId !== prismSlice.id) return;
        const facePiece = blk.face.endsWith('-A') ? 'A' : 'B';
        const axisIdx = prismSlice.axis === 'axial' ? 0 : 1;
        let shift, baseCoord;
        if (parallelSlice && parallelSlice.data) {
          shift = axisIdx === 0 ? [0, centre[1] - prismSlice.cutVal, 0] : [centre[0] - prismSlice.cutVal, 0, 0];
          baseCoord = facePiece === 'B' ? prismSlice.hi : prismSlice.lo;
        } else {
          const g = splitGapMm;
          shift = facePiece === 'A'
            ? (axisIdx === 0 ? [0, g, 0] : [g, 0, 0])
            : (axisIdx === 0 ? [0, -g, 0] : [-g, 0, 0]);
          baseCoord = facePiece === 'A' ? prismSlice.hi : prismSlice.lo;
        }
        const depthDir = (parallelSlice ? (facePiece === 'B' ? -1 : 1) : (facePiece === 'A' ? 1 : -1));
        const [cu, cv] = blk.centreUVmm;
        const [wMm, hMm, dMm] = blk.sizeMm;
        const rad = (blk.rotationDeg * Math.PI) / 180;
        const cs = Math.cos(rad), sn = Math.sin(rad);
        const hw = wMm * 0.5, hh = hMm * 0.5;
        const corners2D = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lu, lv]) => [cu + lu * cs - lv * sn, cv + lu * sn + lv * cs]);
        const to3D = (u, v, dOff) => prismSlice.axis === 'axial'
          ? [u + shift[0], baseCoord + shift[1] + dOff, v + shift[2]]
          : [baseCoord + shift[0] + dOff, v + shift[1], u + shift[2]];
        const fPts = corners2D.map(([u, v]) => to3D(u, v, -depthDir * 0.22));
        const bPts = corners2D.map(([u, v]) => to3D(u, v, depthDir * dMm));
        const tris = [], edges = [];
        const addQ = (a, b, c, d) => tris.push(...a, ...b, ...c, ...a, ...c, ...d);
        addQ(fPts[0], fPts[1], fPts[2], fPts[3]);
        addQ(bPts[0], bPts[1], bPts[2], bPts[3]);
        for (let i = 0; i < 4; i++) {
          const n = (i + 1) % 4;
          addQ(fPts[i], fPts[n], bPts[n], bPts[i]);
          edges.push(...fPts[i], ...fPts[n], ...bPts[i], ...bPts[n], ...fPts[i], ...bPts[i]);
        }
        const fillCol = isDraft ? [0.22, 0.94, 0.78, 0.28] : isSel ? [0.98, 0.78, 0.18, 0.36] : [0.38, 0.76, 0.98, 0.24];
        const edgeCol = isDraft ? [0.66, 0.98, 0.88, 0.98] : isSel ? [1.0, 0.88, 0.35, 1.0] : [0.75, 0.92, 1.0, 0.9];
        gl.depthMask(false);
        drawFlat(new Float32Array(tris), fillCol, gl.TRIANGLES);
        gl.disable(gl.DEPTH_TEST);
        drawFlat(new Float32Array(edges), edgeCol, gl.LINES);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
      };
      for (const blk of blocks) if (!blk.isEnFace) renderPrism(blk, false, blk.cassette === selectedBlockId);
      if (activeBlockDraft) renderPrism(activeBlockDraft, true, false);
    }

    // 3D Physical PM40 Knife + Magnetic Bench Cradle (Cradle & Resting Knife stay FIXED on the bench when rotating specimen!)
    if (knife3D && knife3D.visible && !reconstructedMode) {
      gl.useProgram(progKnife);
      gl.uniform3fv(gl.getUniformLocation(progKnife, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(progKnife, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(progKnife, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(progKnife, 'uPan'), pan);
      gl.uniform1f(gl.getUniformLocation(progKnife, 'uFixedScale'), knife3D.fixedScale || (Math.min(W, H) / 160));
      gl.uniform3fv(gl.getUniformLocation(progKnife, 'uMulColor'), [1, 1, 1]);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);

      if (knife3D.showCradle && knife3D.restPos && knife3D.restRot) {
        gl.uniform1i(gl.getUniformLocation(progKnife, 'uFixedSpace'), knife3D.restFixed ? 1 : 0);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uKnifePos'), knife3D.restPos);
        gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uKnifeRot'), false, knife3D.restRot);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uKnifeScale'), knife3D.restScale || 0.44);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uAlpha'), knife3D.held ? 0.92 : 0.98);
        const cradleHot = knife3D.hoverCradle || (!knife3D.held && knife3D.hoverKnife);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uTint'), knife3D.held ? [0.98, 0.78, 0.24] : [0.36, 0.96, 0.84]);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uTintAmt'), cradleHot ? 1.0 : (knife3D.held ? 0.35 : 0.0));
        gl.bindVertexArray(cradleVao.vao);
        gl.drawArrays(gl.TRIANGLES, 0, cradleVao.count);
      }

      if (knife3D.pos && knife3D.rot) {
        gl.uniform1i(gl.getUniformLocation(progKnife, 'uFixedSpace'), knife3D.knifeFixed ? 1 : 0);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uKnifePos'), knife3D.pos);
        gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uKnifeRot'), false, knife3D.rot);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uKnifeScale'), knife3D.scale || 0.46);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uAlpha'), 1.0);
        const bladeTint = knife3D.warn ? [1.0, 0.72, 0.14] : [0.46, 0.98, 0.88];
        const bladeTintAmt = knife3D.warn ? 0.85 : (knife3D.hoverKnife || knife3D.stroking ? 0.75 : 0.0);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uTint'), bladeTint);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uTintAmt'), bladeTintAmt);
        gl.bindVertexArray(knifeVao.vao);
        gl.drawArrays(gl.TRIANGLES, 0, knifeVao.count);
      }
      gl.enable(gl.CULL_FACE);
    }

    // 3D Tissue-Dye Ink Bottles in FIXED bench space (01 Ink — stay anchored in place while rotating the specimen!)
    if (bottles3D && bottles3D.visible && !reconstructedMode) {
      gl.useProgram(progKnife);
      gl.uniform3fv(gl.getUniformLocation(progKnife, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(progKnife, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(progKnife, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(progKnife, 'uPan'), pan);
      gl.uniform1i(gl.getUniformLocation(progKnife, 'uFixedSpace'), bottles3D.fixed ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(progKnife, 'uFixedScale'), bottles3D.fixedScale || (Math.min(W, H) / 160));
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);

      const idRot = bottles3D.rot || new Float32Array([1,0,0, 0,1,0, 0,0,1]);
      const bScale = bottles3D.scale || 0.74;
      if (bottles3D.trayPos) {
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uKnifePos'), bottles3D.trayPos);
        gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uKnifeRot'), false, bottles3D.trayRot || idRot);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uKnifeScale'), bScale);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uAlpha'), 0.96);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uMulColor'), [1, 1, 1]);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uTint'), [0.32, 0.94, 0.82]);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uTintAmt'), 0.0);
        gl.bindVertexArray(bottleTrayVao.vao);
        gl.drawArrays(gl.TRIANGLES, 0, bottleTrayVao.count);
      }

      for (const b of (bottles3D.items || [])) {
        const liftY = (b.active ? 4.8 : (b.hovered ? 2.2 : 0)) + (b.dropY || 0);
        const pos = [b.pos[0], b.pos[1] + liftY, b.pos[2]];
        const hot = b.active || b.hovered;
        const sc = bScale * (b.scaleMul || 1.0);
        // 1. Coloured dye bottle body
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uKnifePos'), pos);
        gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uKnifeRot'), false, idRot);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uKnifeScale'), sc);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uAlpha'), 1.0);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uMulColor'), b.rgb);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uTint'), [0.95, 1.0, 0.98]);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uTintAmt'), hot ? 0.50 : 0.0);
        gl.bindVertexArray(bottleBodyVao.vao);
        gl.drawArrays(gl.TRIANGLES, 0, bottleBodyVao.count);

        // 2. White wrap label + metallic collar ring
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uMulColor'), [1, 1, 1]);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uTint'), b.rgb);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uTintAmt'), b.active ? 0.45 : 0.14);
        gl.bindVertexArray(bottleLabelVao.vao);
        gl.drawArrays(gl.TRIANGLES, 0, bottleLabelVao.count);

        // 3. Screw cap + nozzle tip (pops up & tilts slightly open when selected!)
        const capPos = b.active ? [pos[0] + 3.4, pos[1] + 4.0, pos[2]] : pos;
        const capRot = b.active
          ? new Float32Array([0.866, 0.5, 0, -0.5, 0.866, 0, 0, 0, 1])
          : idRot;
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uKnifePos'), capPos);
        gl.uniformMatrix3fv(gl.getUniformLocation(progKnife, 'uKnifeRot'), false, capRot);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uMulColor'), [1, 1, 1]);
        gl.uniform3fv(gl.getUniformLocation(progKnife, 'uTint'), [0.95, 1.0, 0.98]);
        gl.uniform1f(gl.getUniformLocation(progKnife, 'uTintAmt'), hot ? 0.35 : 0.0);
        gl.bindVertexArray(bottleCapVao.vao);
        gl.drawArrays(gl.TRIANGLES, 0, bottleCapVao.count);
      }
      gl.enable(gl.CULL_FACE);
    }

    gl.bindVertexArray(null);
  }

  function pickSurfaceAt(pxX, pxY, params) {
    const { W, H, yaw, pitch, centre, zoomScale, pan, drawList, partsOffset } = params;
    ensurePickFbo(W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickFbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const rot = makeViewRotMatrix(yaw, pitch);
    gl.useProgram(progPick);
    gl.uniform3fv(gl.getUniformLocation(progPick, 'uCentre'), centre);
    gl.uniformMatrix3fv(gl.getUniformLocation(progPick, 'uViewRot'), false, rot);
    gl.uniform2f(gl.getUniformLocation(progPick, 'uViewport'), W, H);
    gl.uniform1f(gl.getUniformLocation(progPick, 'uZoomScale'), zoomScale);
    gl.uniform2fv(gl.getUniformLocation(progPick, 'uPan'), pan);
    gl.uniform3fv(gl.getUniformLocation(progPick, 'uSpecScale'), [1, 1, 1]);
    gl.uniform1f(gl.getUniformLocation(progPick, 'uSpecDropY'), 0);
    gl.uniform1i(gl.getUniformLocation(progPick, 'uClipMode'), 0);
    gl.uniform1i(gl.getUniformLocation(progPick, 'uClipAxis'), 0);
    gl.uniform1f(gl.getUniformLocation(progPick, 'uClipVal'), 0);
    gl.uniform1i(gl.getUniformLocation(progPick, 'uSlabOnly'), 0);
    gl.uniform2fv(gl.getUniformLocation(progPick, 'uSlabRange'), [0, 0]);
    gl.uniform1i(gl.getUniformLocation(progPick, 'uPickPieceId'), 0);
    gl.uniform3fv(gl.getUniformLocation(progPick, 'uPieceShift'), [0, 0, 0]);
    gl.uniform1f(gl.getUniformLocation(progPick, 'uPieceScale'), 1);
    gl.uniform3fv(gl.getUniformLocation(progPick, 'uPiecePivot'), [0, 0, 0]);

    for (const key of drawList) {
      if (key === 'Duct' || key === 'TailDuct' || key === 'Lesion') continue;
      const m = meshes[key];
      gl.uniform3fv(gl.getUniformLocation(progPick, 'uOffset'), partsOffset[key]);
      gl.uniform1f(gl.getUniformLocation(progPick, 'uScaleMesh'), 1);
      gl.uniform1i(gl.getUniformLocation(progPick, 'uMeshId'), m.meshId);
      gl.bindVertexArray(vaos[key].vao);
      gl.drawElements(gl.TRIANGLES, vaos[key].count, gl.UNSIGNED_SHORT, 0);
    }

    const readX = Math.max(0, Math.min(W - 1, Math.round(pxX)));
    const readY = Math.max(0, Math.min(H - 1, Math.round(H - 1 - pxY)));
    const out = new Uint8Array(4);
    gl.readPixels(readX, readY, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { meshId: out[0], regionId: out[1] };
  }

  // GPU pick which exact board segment / slice — OR 3D PM40 Knife (250) / Cradle (251) / 3D Ink Bottles (241..245) — is under the cursor!
  function pickPieceAt(pxX, pxY, params) {
    const { W, H, yaw, pitch, centre, zoomScale, pan, drawList, partsOffset, boardPieces, knife3D, bottles3D } = params;
    const hasBoard = Boolean(boardPieces && boardPieces.length);
    const hasKnifePick = Boolean(knife3D && knife3D.visible);
    const hasBottlePick = Boolean(bottles3D && bottles3D.visible && bottles3D.items && bottles3D.items.length);
    if (!hasBoard && !hasKnifePick && !hasBottlePick) return 0;
    ensurePickFbo(W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickFbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const rot = makeViewRotMatrix(yaw, pitch);
    if (hasBoard) {
      gl.useProgram(progPick);
      gl.uniform3fv(gl.getUniformLocation(progPick, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(progPick, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(progPick, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(progPick, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(progPick, 'uPan'), pan);
      gl.uniform3fv(gl.getUniformLocation(progPick, 'uSpecScale'), [1, 1, 1]);
      gl.uniform1f(gl.getUniformLocation(progPick, 'uSpecDropY'), 0);

      const pickableKeys = drawList.filter(k => k !== 'Duct' && k !== 'TailDuct' && k !== 'Lesion');
      for (const pc of boardPieces) {
        if ((pc.alpha !== undefined && pc.alpha <= 0.05) || !pc.pickId) continue;
        gl.uniform1i(gl.getUniformLocation(progPick, 'uClipMode'), pc.clipMode || 0);
        gl.uniform1i(gl.getUniformLocation(progPick, 'uClipAxis'), pc.clipAxis || 0);
        gl.uniform1f(gl.getUniformLocation(progPick, 'uClipVal'), pc.clipVal || 0);
        gl.uniform1i(gl.getUniformLocation(progPick, 'uSlabOnly'), pc.slabOnly || 0);
        gl.uniform2fv(gl.getUniformLocation(progPick, 'uSlabRange'), pc.slabRange || [0, 0]);
        gl.uniform1i(gl.getUniformLocation(progPick, 'uPickPieceId'), pc.pickId);
        gl.uniform3fv(gl.getUniformLocation(progPick, 'uPieceShift'), pc.shift || [0, 0, 0]);
        gl.uniform1f(gl.getUniformLocation(progPick, 'uPieceScale'), pc.scale !== undefined ? pc.scale : 1);
        gl.uniform3fv(gl.getUniformLocation(progPick, 'uPiecePivot'), pc.pivot || [0, 0, 0]);
        for (const key of pickableKeys) {
          const m = meshes[key];
          gl.uniform3fv(gl.getUniformLocation(progPick, 'uOffset'), partsOffset[key]);
          gl.uniform1f(gl.getUniformLocation(progPick, 'uScaleMesh'), 1);
          gl.uniform1i(gl.getUniformLocation(progPick, 'uMeshId'), m.meshId);
          gl.bindVertexArray(vaos[key].vao);
          gl.drawElements(gl.TRIANGLES, vaos[key].count, gl.UNSIGNED_SHORT, 0);
        }
      }
    }

    if (hasKnifePick || hasBottlePick) {
      gl.useProgram(progKnifePick);
      gl.uniform3fv(gl.getUniformLocation(progKnifePick, 'uCentre'), centre);
      gl.uniformMatrix3fv(gl.getUniformLocation(progKnifePick, 'uViewRot'), false, rot);
      gl.uniform2f(gl.getUniformLocation(progKnifePick, 'uViewport'), W, H);
      gl.uniform1f(gl.getUniformLocation(progKnifePick, 'uZoomScale'), zoomScale);
      gl.uniform2fv(gl.getUniformLocation(progKnifePick, 'uPan'), pan);
      gl.disable(gl.CULL_FACE);

      if (hasKnifePick) {
        gl.uniform1f(gl.getUniformLocation(progKnifePick, 'uFixedScale'), knife3D.fixedScale || (Math.min(W, H) / 160));
        if (knife3D.showCradle && knife3D.restPos && knife3D.restRot) {
          gl.uniform1i(gl.getUniformLocation(progKnifePick, 'uFixedSpace'), knife3D.restFixed ? 1 : 0);
          gl.uniform3fv(gl.getUniformLocation(progKnifePick, 'uKnifePos'), knife3D.restPos);
          gl.uniformMatrix3fv(gl.getUniformLocation(progKnifePick, 'uKnifeRot'), false, knife3D.restRot);
          gl.uniform1f(gl.getUniformLocation(progKnifePick, 'uKnifeScale'), (knife3D.restScale || 0.44) * 1.20);
          gl.uniform1i(gl.getUniformLocation(progKnifePick, 'uPickPieceId'), knife3D.held ? 251 : 250);
          gl.bindVertexArray(cradleVao.vao);
          gl.drawArrays(gl.TRIANGLES, 0, cradleVao.count);
        }
        if (!knife3D.held && knife3D.pos && knife3D.rot) {
          gl.uniform1i(gl.getUniformLocation(progKnifePick, 'uFixedSpace'), knife3D.knifeFixed ? 1 : 0);
          gl.uniform3fv(gl.getUniformLocation(progKnifePick, 'uKnifePos'), knife3D.pos);
          gl.uniformMatrix3fv(gl.getUniformLocation(progKnifePick, 'uKnifeRot'), false, knife3D.rot);
          gl.uniform1f(gl.getUniformLocation(progKnifePick, 'uKnifeScale'), (knife3D.scale || 0.46) * 1.18);
          gl.uniform1i(gl.getUniformLocation(progKnifePick, 'uPickPieceId'), 250);
          gl.bindVertexArray(knifeVao.vao);
          gl.drawArrays(gl.TRIANGLES, 0, knifeVao.count);
        }
      }
      if (hasBottlePick) {
        const idRot = bottles3D.rot || new Float32Array([1,0,0, 0,1,0, 0,0,1]);
        const bScale = (bottles3D.scale || 0.74) * 1.18;
        gl.uniform1i(gl.getUniformLocation(progKnifePick, 'uFixedSpace'), bottles3D.fixed ? 1 : 0);
        gl.uniform1f(gl.getUniformLocation(progKnifePick, 'uFixedScale'), bottles3D.fixedScale || (Math.min(W, H) / 160));
        for (const b of bottles3D.items) {
          const liftY = (b.active ? 4.8 : (b.hovered ? 2.2 : 0)) + (b.dropY || 0);
          gl.uniform3fv(gl.getUniformLocation(progKnifePick, 'uKnifePos'), [b.pos[0], b.pos[1] + liftY, b.pos[2]]);
          gl.uniformMatrix3fv(gl.getUniformLocation(progKnifePick, 'uKnifeRot'), false, idRot);
          gl.uniform1f(gl.getUniformLocation(progKnifePick, 'uKnifeScale'), bScale);
          gl.uniform1i(gl.getUniformLocation(progKnifePick, 'uPickPieceId'), 240 + b.regionId);
          gl.bindVertexArray(bottleBodyVao.vao);
          gl.drawArrays(gl.TRIANGLES, 0, bottleBodyVao.count);
          gl.bindVertexArray(bottleCapVao.vao);
          gl.drawArrays(gl.TRIANGLES, 0, bottleCapVao.count);
        }
      }
      gl.enable(gl.CULL_FACE);
    }

    // Generous 19x19 px neighbourhood hitbox so thin 3-5 mm slices on the board are effortless to select!
    const R = 9;
    const cx = Math.max(0, Math.min(W - 1, Math.round(pxX)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(H - 1 - pxY)));
    const x0 = Math.max(0, cx - R), y0 = Math.max(0, cy - R);
    const rw = Math.min(W, cx + R + 1) - x0;
    const rh = Math.min(H, cy + R + 1) - y0;
    const buf = new Uint8Array(rw * rh * 4);
    gl.readPixels(x0, y0, rw, rh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const lx = cx - x0, ly = cy - y0;
    const centerPid = buf[(ly * rw + lx) * 4 + 2];
    // Collect slice pickIds so a thin slice within ±9px gets generous priority even near a stump edge!
    const slicePickSet = new Set();
    if (boardPieces) {
      for (const pc of boardPieces) if (pc.isSlice && pc.pickId) slicePickSet.add(pc.pickId);
    }
    if (centerPid >= 240 || (centerPid > 0 && slicePickSet.has(centerPid))) return centerPid;

    let bestSlice = 0, bestSliceD2 = 1e9;
    let bestAny = centerPid, bestAnyD2 = centerPid > 0 ? 0 : 1e9;
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        const pid = buf[(dy * rw + dx) * 4 + 2];
        if (!pid) continue;
        const d2 = (dx - lx) * (dx - lx) + (dy - ly) * (dy - ly);
        if (slicePickSet.has(pid) && d2 < bestSliceD2) { bestSliceD2 = d2; bestSlice = pid; }
        if (d2 < bestAnyD2) { bestAnyD2 = d2; bestAny = pid; }
      }
    }
    return bestSlice || bestAny || 0;
  }

  return { drawScene, pickSurfaceAt, pickPieceAt, uploadCutTexture, uploadSliceTexture, clearSliceTextures };
}
