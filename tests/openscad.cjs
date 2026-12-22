// Runs code through real OpenSCAD (the WebAssembly build) and measures what it made.
// Point OPENSCAD_DIR at a folder holding openscad-worker-inlined.js and openscad.wasm.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = process.env.OPENSCAD_DIR || path.resolve(__dirname, '../../openscad--dev');

let factory = null;
function load() {
  if (factory) return factory;
  const source = fs.readFileSync(path.join(DIR, 'openscad-worker-inlined.js'), 'utf8');
  const only = source.slice(0, source.indexOf('importScripts("https://'));
  const sandbox = {
    console, WebAssembly, TextDecoder, TextEncoder, URL, performance, setTimeout, clearTimeout,
    crypto: globalThis.crypto, importScripts() {}, location: { href: 'http://localhost/' }
  };
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(only + '\nself.OpenSCAD = OpenSCAD;', ctx);
  const wasmBinary = fs.readFileSync(path.join(DIR, 'openscad.wasm'));
  factory = (log) => sandbox.OpenSCAD({ noInitialRun: true, wasmBinary, print: log, printErr: log });
  return factory;
}

const available = () => fs.existsSync(path.join(DIR, 'openscad.wasm'));

// { ok, log, size: [x, y, z], volume } for 3D code, { ok, log, size, area } for 2D code.
async function run(code, files, options) {
  const log = [];
  const app = await load()((t) => log.push(t));
  app.FS.mkdir('/work');
  app.FS.chdir('/work');
  app.FS.writeFile('in.scad', code);
  Object.entries(files || {}).forEach(([name, text]) => app.FS.writeFile(name, text));
  const out = options && options.flat ? 'out.svg' : 'out.stl';
  let status;
  try { status = app.callMain(['in.scad', '-o', out]); } catch (e) { log.push(String(e)); }
  const warnings = log.filter((l) => /WARNING|ERROR|DEPRECATED/.test(l) && !/fontconfig/i.test(l));
  let made = null;
  try { made = app.FS.readFile(out, { encoding: 'utf8' }); } catch (e) {}
  if (!made) return { ok: false, status, log, warnings };
  return Object.assign({ ok: true, log, warnings }, out === 'out.stl' ? measureStl(made) : measureSvg(made));
}

function bounds(points) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  points.forEach((p) => p.forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); }));
  return { lo, hi, size: lo.map((v, i) => hi[i] - v) };
}

function measureStl(text) {
  const pts = [...text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
  let volume = 0;
  for (let i = 0; i < pts.length; i += 3) {
    const [a, b, c] = pts.slice(i, i + 3);
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return Object.assign({ volume, triangles: pts.length / 3 }, bounds(pts));
}

// OpenSCAD writes outlines as M/L/z with y pointing down.
function measureSvg(text) {
  const d = (text.match(/<path d="([^"]*)"/) || [])[1] || '';
  let area = 0;
  const all = [];
  d.split(/z/i).forEach((part) => {
    const pts = [...part.matchAll(/(-?[\d.e+-]+),(-?[\d.e+-]+)/g)].map((m) => [+m[1], -m[2]]);
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += (p[0] * q[1] - q[0] * p[1]) / 2; });
    all.push(...pts);
  });
  return Object.assign({ area: Math.abs(area) }, bounds(all));
}

module.exports = { available, run };
