// Opens index.html in jsdom, with stand-ins for the three things jsdom lacks: WebGL, SVG
// measuring, and Web Workers. The worker stand-in runs the real worker source in its own vm
// context, so geometry, Manifold included, is what a browser would compute.
//
// jsdom is not in this repo. Install it anywhere and point NODE_PATH at it:
//   NODE_PATH=/path/to/node_modules node tests/check-export.cjs

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');

const PAGE_STUBS = `
(function () {
  function matrix() {
    var m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    ['translate', 'scale', 'inverse', 'multiply'].forEach(function (n) { m[n] = function () { return matrix(); }; });
    return m;
  }
  var S = window.SVGElement.prototype;
  S.getBBox = function () { return { x: 0, y: 0, width: 60, height: 20 }; };
  S.getComputedTextLength = function () { return (this.textContent || '').length * 7; };
  S.getScreenCTM = S.getCTM = matrix;
  S.createSVGMatrix = matrix;
  S.createSVGPoint = function () { return { x: 0, y: 0, matrixTransform: function () { return { x: 0, y: 0 }; } }; };
  HTMLCanvasElement.prototype.getContext = function (kind) {
    return kind === '2d' ? { drawImage: function () {}, fillRect: function () {}, clearRect: function () {} } : null;
  };
  HTMLCanvasElement.prototype.toDataURL = function (t) { return 'data:' + (t || 'image/png') + ';base64,AAAA'; };
  function Renderer(o) {
    this.domElement = o && o.canvas || document.createElement('canvas');
    this.xr = { enabled: false, isPresenting: false, addEventListener: function () {}, getController: function () { return new THREE.Object3D(); }, getControllerGrip: function () { return new THREE.Object3D(); } };
  }
  Renderer.prototype = { setSize: function () {}, setClearColor: function () {}, setPixelRatio: function () {},
    setAnimationLoop: function () {}, render: function () { Renderer.draws = (Renderer.draws || 0) + 1; }, getSize: function () { return { width: 500, height: 500 }; } };
  THREE.WebGLRenderer = Renderer;
  window.WebGLRenderingContext = window.WebGLRenderingContext || function () {};
})();
`;

function makeWorkerClass(blobs, log) {
  return class FakeWorker {
    constructor(url) {
      this.dead = false;
      this.listeners = [];
      const self = {
        console: { log() {}, warn() {}, error: log }, setTimeout, clearTimeout, Promise, URL,
        addEventListener: (type, fn) => { if (type === 'message') this.listeners.push(fn); },
        postMessage: (data) => setTimeout(() => { if (!this.dead && this.onmessage) this.onmessage({ data }); }, 0)
      };
      self.self = self;
      self.WebAssembly = WebAssembly;
      self.TextDecoder = TextDecoder;
      self.importScripts = (u) => {
        const file = path.join(ROOT, decodeURIComponent(new URL(u).pathname));
        vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
      };
      const ctx = vm.createContext(self);
      const source = blobs.get(url).replace(/\bimport\(MANIFOLD_ABS\)/, 'loadManifold(MANIFOLD_ABS)');
      // Manifold checks its arguments with instanceof, so it has to live in the same context as
      // the code that calls it. That rules out a real import().
      self.loadManifold = () => {
        const dir = path.join(ROOT, 'vendor/manifold');
        const code = fs.readFileSync(path.join(dir, 'manifold.js'), 'utf8')
          .replace(/import\.meta\.url/g, '"http://localhost/manifold.js"').replace(/export default Module;?/, 'self.ManifoldModule = Module;');
        vm.runInContext('(function(process){' + code + '\n})()', ctx);
        const wasmBinary = fs.readFileSync(path.join(dir, 'manifold.wasm'));
        return Promise.resolve({ default: () => self.ManifoldModule({ wasmBinary }) });
      };
      this.ctx = ctx;
      vm.runInContext(source, ctx);
    }
    postMessage(data) {
      // A real worker gets copies made of its own Array and Object. Manifold can tell.
      this.copy = this.copy || vm.runInContext(`(function copy(v, tag) {
        if (Array.isArray(v)) return Array.from(v, (x) => copy(x, tag));
        if (v && tag(v) === '[object Object]') { const o = {}; for (const k in v) o[k] = copy(v[k], tag); return o; }
        return v;
      })`, this.ctx);
      const mine = this.copy(data, (v) => Object.prototype.toString.call(v));
      setTimeout(() => { if (!this.dead) this.listeners.forEach((fn) => fn({ data: mine })); }, 0);
    }
    terminate() { this.dead = true; }
  };
}

// A real address, because localStorage and font requests do not work from file://.
let base = null;
function serve() {
  if (base) return base;
  base = new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
      res.end(fs.readFileSync(file));
    });
    server.unref();
    server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port + '/'));
  });
  return base;
}

async function openPage(options) {
  options = options || {};
  const address = await serve();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(e.message + (e.detail && e.detail.stack ? '\n' + e.detail.stack : '')));
  if (options.verbose) vc.sendTo(console);
  const file = path.join(ROOT, options.page || 'index.html');
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/(<script[^>]*dist\/viewer_compressed[^>]*><\/script>)/, (m) => m + '<script>' + PAGE_STUBS + '</script>');
  html = html.replace(/<script src="\/(assets|platform-adapters)[^>]*><\/script>/g, '');
  const blobs = new Map();
  let n = 0;
  const dom = new JSDOM(html, {
    url: address + (options.page || 'index.html'), runScripts: 'dangerously', resources: 'usable',
    pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.Worker = makeWorkerClass(blobs, (...a) => errors.push(a.join(' ')));
      w.URL.createObjectURL = (b) => { const u = 'blob:test/' + (++n); blobs.set(u, b && b._text || ''); return u; };
      w.URL.revokeObjectURL = () => {};
      const RealBlob = w.Blob;
      w.Blob = function (parts, opts) {
        const b = new RealBlob(parts, opts);
        if ((parts || []).every((p) => typeof p === 'string')) b._text = parts.join('');
        return b;
      };
      w.Blob.prototype = RealBlob.prototype;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }));
      w.scrollTo = () => {};
      w.structuredClone = structuredClone;
      if (options.beforeParse) options.beforeParse(w);
    }
  });
  const w = dom.window;
  await waitFor(() => w.Blockscad && w.Blockscad.workspace && w.Blockscad.gProcessor, 30000, 'the app to start', () => errors.slice(0, 4).join('\n'));
  return { dom, w, errors, close: () => w.close() };
}

async function waitFor(test, ms, what, detail) {
  const until = Date.now() + ms;
  for (;;) {
    let ok = false;
    try { ok = test(); } catch (e) {}
    if (ok) return ok;
    if (Date.now() > until) throw new Error('timed out waiting for ' + what + (detail ? '\n' + detail() : ''));
    await new Promise((r) => setTimeout(r, 20));
  }
}

const num = (name, value) => `<value name="${name}"><block type="math_number"><field name="NUM">${value}</field></block></value>`;

// Replaces what is on the workspace. xml is the inside of <xml>.
function loadBlocks(w, xml) {
  w.Blockscad.workspace.clear();
  const dom = w.Blockly.Xml.textToDom('<xml xmlns="http://www.w3.org/1999/xhtml">' + xml + '</xml>');
  w.Blockly.Xml.domToWorkspace(dom, w.Blockscad.workspace);
  return w.Blockscad.workspace.getTopBlocks(true);
}

// Renders the workspace and resolves with the csg.js object, or rejects with the app's message.
async function render(w) {
  const proc = w.Blockscad.gProcessor;
  await new Promise((r) => setTimeout(r, 30)); // block typing waits a tick
  let done = false;
  const mark = () => { done = true; };
  w.document.body.addEventListener('renderDone', mark, { once: true });
  w.Blockscad.doRender();
  try {
    await waitFor(() => done, 60000, 'the render to finish', () => w.document.getElementById('error-message').textContent + ' ' + w.$('.alert').text());
  } finally {
    w.document.body.removeEventListener('renderDone', mark);
  }
  const err = w.document.getElementById('error-message').textContent;
  if (err) throw new Error(err);
  return proc.currentObject;
}

function volume(csg) {
  let v = 0;
  csg.polygons.forEach((p) => {
    const a = p.vertices[0].pos;
    for (let i = 1; i + 1 < p.vertices.length; i++) v += a.dot(p.vertices[i].pos.cross(p.vertices[i + 1].pos)) / 6;
  });
  return v;
}

function size(shape) {
  const b = shape.getBounds();
  return ['x', 'y', 'z'].map((k) => (b[1][k] === undefined ? 0 : b[1][k] - b[0][k]));
}

module.exports = { ROOT, openPage, waitFor, loadBlocks, render, volume, size, num };
