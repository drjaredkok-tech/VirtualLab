#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = __dirname;
const srcDir = path.join(rootDir, 'src');
const outHtmlPath = path.join(rootDir, 'index.html');

const template = fs.readFileSync(path.join(srcDir, 'index.template.html'), 'utf8');
const css = fs.readFileSync(path.join(srcDir, 'styles.css'), 'utf8');
const loaderJs = fs.readFileSync(path.join(srcDir, 'loader.js'), 'utf8');
const rawLine = fs.readFileSync(path.join(srcDir, 'meshes.raw.js'), 'utf8').trim();
const engineJs = fs.readFileSync(path.join(srcDir, 'engine.js'), 'utf8');
const uiJs = fs.readFileSync(path.join(srcDir, 'ui.js'), 'utf8');

const bundled = template
  .replace('/*__STYLES__*/', () => css)
  .replace('/*__LOADER_JS__*/', () => loaderJs)
  .replace('/*__RAW_DATA__*/', () => rawLine)
  .replace('/*__ENGINE_JS__*/', () => engineJs)
  .replace('/*__UI_JS__*/', () => uiJs);

fs.writeFileSync(outHtmlPath, bundled, 'utf8');
console.log(`Built ${outHtmlPath} (${(bundled.length / 1024 / 1024).toFixed(2)} MB)`);

// Quick Node validation of mesh decoding, axial slicer, and exploded-view clearances
const sandbox = {
  atob: b => Buffer.from(b, 'base64').toString('binary'),
  console,
  Float32Array, Int16Array, Int8Array, Uint8Array, Uint16Array,
  Math, Object, Array, Number, Boolean, String,
};
vm.createContext(sandbox);
vm.runInContext(rawLine.replace(/^const /, 'var ') + '\n' + engineJs, sandbox);

const meshes = sandbox.decodeMeshes(sandbox.raw);
const active = ['Head', 'Classical', 'CBD', 'Duct', 'Lesion'];
const zeroOff = { Head: [0,0,0], Classical: [0,0,0], CBD: [0,0,0], Duct: [0,0,0], Lesion: [-17,4,2] };
for (const cutY of [-12, 2, 10]) {
  const counts = {};
  for (const k of active) {
    const segs = sandbox.sliceMeshWithPlane(meshes[k], 'axial', cutY, k === 'Lesion' ? 0.92 : 1, zeroOff[k]);
    counts[k] = segs.length / 4;
  }
  console.log(`Axial slice Y=${cutY}mm segment counts:`, JSON.stringify(counts));
}

const expOffsets = {
  Classical: [-78, -18, -10],
  Head: [24, -6, 0],
  CBD: [12, 66, -16],
  Duct: [24, -6, 38],
  Lesion: [-17 + 24 + 8, 4 - 6 - 46, 2 + 34],
};
const boxes = {};
for (const [k, o] of Object.entries(expOffsets)) {
  const m = meshes[k], r = k === 'Lesion' ? 0.92 : 1;
  boxes[k] = {
    min: [m.min[0] * r + o[0], m.min[1] * r + o[1], m.min[2] * r + o[2]],
    max: [m.max[0] * r + o[0], m.max[1] * r + o[1], m.max[2] * r + o[2]],
  };
}
const keys = Object.keys(boxes);
let overlaps = 0;
for (let i = 0; i < keys.length; i++) {
  for (let j = i + 1; j < keys.length; j++) {
    const a = boxes[keys[i]], b = boxes[keys[j]];
    const ov = a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
               a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
               a.min[2] < b.max[2] && a.max[2] > b.min[2];
    if (ov) { overlaps++; console.log('CLIP WARNING:', keys[i], '<->', keys[j]); }
  }
}
console.log('Exploded view 100% pairwise 3D bbox overlaps (Classical Whipple):', overlaps);
