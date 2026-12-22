// The parts around the blocks: auto-render, sliders, pictures, Print Check, search, Code tab.
//   NODE_PATH=<a node_modules with jsdom> node tests/check-ui.cjs [part of a name]
// jsdom has no layout and no WebGL, so nothing here says how any of it looks.

const assert = require('assert');
const h = require('./harness.cjs');
const { num } = h;

const block = (type, inner) => `<block type="${type}">${inner || ''}</block>`;
const field = (name, value) => `<field name="${name}">${value}</field>`;
const inside = (name, xml) => `<statement name="${name}">${xml}</statement>`;
const variable = (name, v) => `<value name="${name}">${block('variables_get', field('VAR', v))}</value>`;
const cube = (x, y, z) => block('cube', field('CENTERDROPDOWN', false) + num('XVAL', x) + num('YVAL', y) + num('ZVAL', z));
const move = (x, y, z, xml) => block('translate', num('XVAL', x) + num('YVAL', y) + num('ZVAL', z) + inside('A', xml));
const slider = (now) => block('bs_slider', field('VAR', 'wide') + field('MIN', 5) + field('MAX', 50) + field('START', now));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const blobs = [];
  const { w, errors } = await h.openPage({
    beforeParse(win) {
      const Made = win.Blob;
      win.Blob = function (parts, o) { blobs.push((parts || []).filter((p) => typeof p === 'string').join('')); return new Made(parts, o); };
      win.Blob.prototype = Made.prototype;
    }
  });
  const S = w.Blockscad, d = w.document, proc = S.gProcessor;
  const width = () => h.size(proc.currentObject)[0];
  const said = () => d.getElementById('bs-render-time').textContent;
  const wide = (n) => h.waitFor(() => proc.hasSolid() && !proc.processing && Math.abs(width() - n) < 0.01, 8000, 'a model ' + n + ' wide');
  const levels = (r) => r.items.map((i) => i.level[0]).join('');
  const outline = (svg) => new Promise((yes, no) => S.readPicture(svg, (e, o) => (e ? no(new Error(e)) : yes(o))));
  const area = async (inner) => {
    const o = await outline('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + inner + '</svg>');
    let a = 0;
    o.c.forEach((c) => { for (let i = 0; i < c.length; i += 2) { const j = (i + 2) % c.length; a += (c[i] * c[j + 1] - c[j] * c[i + 1]) / 2; } });
    return { a, o };
  };
  await h.waitFor(() => d.getElementById('bs-auto') && d.getElementById('bs-search') && S.viewButtons, 8000, 'the added buttons');

  const TESTS = {
    async 'auto-render follows an edit'() {
      h.loadBlocks(w, cube(10, 10, 10));
      await wide(10);
      const b = S.workspace.getTopBlocks()[0];
      b.getInputTargetBlock('XVAL').setFieldValue('25', 'NUM');
      await wide(25);
      assert.match(said(), /s$/);
    },
    async 'only a warmed-up draw can turn Auto off'() {
      const box = d.querySelector('#bs-auto input');
      const took = (total, cold) => {
        S.lastRenderStats = { total, cold, arrived: Date.now() };
        d.body.dispatchEvent(new w.Event('renderDone'));
        return box.checked;
      };
      h.loadBlocks(w, cube(10, 10, 10));
      await wide(10);
      await h.render(w);
      assert.equal(S.lastRenderStats.cold, false, 'the same worker again');
      S.doRender();
      proc.abort();
      await h.render(w);
      assert.equal(S.lastRenderStats.cold, true, 'a new worker after a stopped draw');
      assert.equal(took(6500, true), true);
      assert.equal(took(12000, true), false);
      assert.equal(took(6500, true), false);
      assert.equal(took(300, false), true);
      assert.equal(took(2000, false), false);
      assert.equal(took(300, false), true);
      h.loadBlocks(w, cube(25, 10, 10));
      await wide(25);
    },
    async 'an empty spot keeps the last model and does not complain'() {
      S.workspace.getTopBlocks()[0].getInputTargetBlock('XVAL').dispose();
      await sleep(900);
      assert.match(d.getElementById('bs-note').textContent, /empty spot/);
      assert.equal(width(), 25);
      assert.equal(d.getElementById('error-message').textContent, '');
    },
    async 'clearing the blocks clears the model'() {
      S.workspace.clear();
      await h.waitFor(() => !proc.hasSolid(), 3000, 'an empty viewer');
    },
    async 'Auto off stays off, and Render still works'() {
      const box = d.querySelector('#bs-auto input');
      box.checked = false;
      box.dispatchEvent(new w.Event('change'));
      h.loadBlocks(w, cube(10, 10, 10));
      await wide(10);
      S.workspace.getTopBlocks()[0].getInputTargetBlock('XVAL').setFieldValue('12', 'NUM');
      await sleep(1000);
      assert.equal(width(), 10);
      await h.render(w);
      assert.equal(width(), 12);
      box.checked = true;
      box.dispatchEvent(new w.Event('change'));
    },
    async 'auto-render does not mark the project changed'() {
      h.loadBlocks(w, cube(14, 10, 10));
      await wide(14);
      await sleep(100);
      let changes = 0;
      const count = (e) => { if (e.type !== w.Blockly.Events.UI) changes++; };
      S.workspace.addChangeListener(count);
      S.doRender();
      await sleep(900);
      S.workspace.removeChangeListener(count);
      assert.equal(changes, 0);
    },
    async 'dragging a slider is one undo'() {
      h.loadBlocks(w, slider(20) + block('cube', field('CENTERDROPDOWN', false) + variable('XVAL', 'wide') + num('YVAL', 5) + num('ZVAL', 5)));
      await wide(20);
      const input = d.querySelector('#bs-sliders input');
      for (const x of [21, 25, 33]) { input.value = x; input.dispatchEvent(new w.Event('input')); await sleep(40); }
      input.dispatchEvent(new w.Event('change'));
      await wide(33);
      S.workspace.undo(false);
      await wide(20);
      assert.equal(d.querySelector('#bs-sliders input').value, '20');
    },
    async 'undo and Delete work while a slider has the focus'() {
      const input = d.querySelector('#bs-sliders input');
      const press = (el, keyCode, more) => el.dispatchEvent(new w.KeyboardEvent('keydown', { keyCode, bubbles: true, cancelable: true, ...more }));
      input.focus();
      input.value = 40; input.dispatchEvent(new w.Event('input')); input.dispatchEvent(new w.Event('change'));
      await wide(40);
      press(input, 90, { metaKey: true });
      await wide(20);
      d.getElementById('blocklyDiv').dispatchEvent(new w.Event('pointerdown', { bubbles: true }));
      assert.notEqual(d.activeElement, input);
    },
    async 'letting go of a slider while it draws still ends on its value'() {
      const input = d.querySelector('#bs-sliders input');
      for (const [n, wait] of [[30, 20], [41, 24], [22, 28], [45, 35], [27, 45]]) {
        input.value = n;
        input.dispatchEvent(new w.Event('input'));
        await sleep(wait);
        input.dispatchEvent(new w.Event('change'));
        await wide(n);
      }
      input.value = 20;
      input.dispatchEvent(new w.Event('input'));
      input.dispatchEvent(new w.Event('change'));
      await wide(20);
    },
    async 'a slider with a decimal keeps its step across whole numbers'() {
      const before = w.Blockly.Xml.workspaceToDom(S.workspace);
      h.loadBlocks(w, block('bs_slider', field('VAR', 'wide') + field('MIN', 2) + field('MAX', 6) + field('START', 3.5)) + block('cube', field('CENTERDROPDOWN', false) + variable('XVAL', 'wide') + num('YVAL', 5) + num('ZVAL', 5)));
      await wide(3.5);
      const input = d.querySelector('#bs-sliders input');
      for (const v of ['3.6', '4', '4.1', '3', '2']) {
        input.value = v;
        input.dispatchEvent(new w.Event('input'));
        await sleep(40);
        assert.ok(input.isConnected, 'the control was replaced at ' + v);
        assert.equal(input.step, '0.1');
      }
      input.dispatchEvent(new w.Event('change'));
      await wide(2);
      const xml = w.Blockly.Xml.domToText(w.Blockly.Xml.workspaceToDom(S.workspace));
      S.workspace.clear();
      w.Blockly.Xml.domToWorkspace(w.Blockly.Xml.textToDom(xml), S.workspace);
      await wide(2);
      assert.equal(d.querySelector('#bs-sliders input').step, '0.1');
      assert.match(S.codeForOutput(), /wide=2; \/\/ \[2:0\.1:6\]/);
      S.workspace.clear();
      w.Blockly.Xml.domToWorkspace(before, S.workspace);
      await wide(20);
    },
    'the browser keeps its own undo to text fields'() {
      const stopped = (el) => { const e = new w.KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
      assert.equal(stopped(d.querySelector('#bs-search input')), false);
      assert.equal(stopped(d.body), true);
      assert.equal(stopped(d.querySelector('#bs-sliders input')), true);
    },
    'saving says where it goes'() {
      S.setHost({ savesToFiles: true });
      assert.equal(d.getElementById('saveOpenscad').textContent, 'Save OpenSCAD code to My Files');
      assert.equal(d.getElementById('saveLocal').textContent, 'Save Blocks to your Computer');
    },
    'saving blocks is a download, whatever the page did to saveAs'() {
      const theirs = w.saveAs;
      let taken = 0;
      w.saveAs = () => { taken++; };
      const made = blobs.length;
      d.getElementById('saveLocal').click();
      w.saveAs = theirs;
      assert.equal(taken, 0);
      assert.match(blobs.slice(made).join(''), /<xml[\s\S]*bs_slider/);
    },
    'picking GLB is not an error'() {
      const menu = d.getElementById('render-type');
      if (!menu.querySelector('[value=glb]')) menu.add(new w.Option('GLB', 'glb'));
      menu.value = 'glb';
      menu.dispatchEvent(new w.Event('change'));
      assert.equal(proc.selectedFormatInfo().extension, 'glb');
    },
    async 'an empty text box waits, and typing in it never deletes a block'() {
      const before = w.Blockly.Xml.workspaceToDom(S.workspace);
      h.loadBlocks(w, block('bs_textbox', field('VAR', 'who') + field('TEXT', 'Bo')) + block('bs_3dtext', field('CENTERDROPDOWN', 'false') + variable('TEXT', 'who') + num('SIZE', 10) + num('THICKNESS', 2)));
      await h.waitFor(() => proc.hasSolid() && !proc.processing, 8000, 'the word');
      await sleep(700);
      const typed = d.querySelector('#bs-sliders input');
      typed.value = '';
      typed.dispatchEvent(new w.Event('input'));
      await sleep(900);
      assert.ok(proc.hasSolid());
      assert.match(d.getElementById('bs-note').textContent, /text box is empty/);
      assert.equal(d.getElementById('error-message').textContent, '');
      S.workspace.getTopBlocks(true)[1].select();
      d.querySelector('#bs-sliders input').dispatchEvent(new w.KeyboardEvent('keydown', { keyCode: 8, bubbles: true, cancelable: true }));
      assert.equal(S.workspace.getTopBlocks().length, 2);
      assert.equal(S.workspace.getAllBlocks().find((b) => b.type === 'bs_3dtext').getField('CENTERDROPDOWN').getText(), 'left');
      S.workspace.clear();
      w.Blockly.Xml.domToWorkspace(before, S.workspace);
    },
    'a press in the search box is left alone'() {
      const press = (el) => { const e = new w.Event('pointerdown', { bubbles: true, cancelable: true }); e.button = 0; el.dispatchEvent(e); return e.defaultPrevented; };
      assert.equal(press(d.querySelector('#bs-search input')), false);
      assert.equal(press(d.querySelector('.blocklyTreeRow')), true);
    },
    async 'a saved view names itself in the menu'() {
      await h.waitFor(() => proc.viewer.controls.targetSpherical, 3000, 'the controls');
      for (const [name, theta, phi] of [['top', -Math.PI, 0.05], ['right', Math.PI / 2 - 2 * Math.PI, Math.PI / 2]]) {
        w.applyGalleryView({ radius: 90, theta, phi, target: [0, 0, 0] });
        assert.equal(d.getElementById('viewMenu').value, name);
      }
    },
    async 'renaming a slider keeps its blocks'() {
      w.Blockly.Variables.renameVariable('wide', 'tall', S.workspace);
      assert.match(S.codeForOutput(), /tall=20; \/\/ \[5:50\][\s\S]*cube\(\[tall/);
      await sleep(50);
      assert.equal(d.querySelector('#bs-sliders label span').textContent, 'tall');
    },
    async 'a picture survives save and open'() {
      h.loadBlocks(w, block('bs_picture', num('WIDTH', 40)));
      const o = await outline('<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="50"/></svg>');
      S.workspace.getTopBlocks()[0].setPicture_('logo.svg', o);
      const xml = w.Blockly.Xml.domToText(w.Blockly.Xml.workspaceToDom(S.workspace));
      S.workspace.clear();
      w.Blockly.Xml.domToWorkspace(w.Blockly.Xml.textToDom(xml), S.workspace);
      const flat = await h.render(w);
      assert.ok(Math.abs(flat.area() - 800) < 1, 'area ' + flat.area());
    },
    async 'SVG shapes, colors and transforms'() {
      // Each is the share of its own bounding box that ends up filled.
      const share = async (inner) => { const { a, o } = await area(inner); let lo = Infinity, hi = -Infinity; o.c.forEach((c) => c.forEach((v, i) => { if (i % 2) { lo = Math.min(lo, v); hi = Math.max(hi, v); } })); return a / (o.w * (hi - lo)); };
      const cases = [
        ['circle', '<circle cx="50" cy="50" r="20"/>', Math.PI / 4],
        ['arc path with joined flags', '<path d="M30 50a20 20 0 0140 0a20 20 0 01-40 0z"/>', Math.PI / 4],
        ['turned square', '<g transform="translate(50 50) rotate(45)"><rect x="-10" y="-10" width="20" height="20"/></g>', 0.5],
        ['stroke with no fill', '<rect x="10" y="10" width="40" height="40" fill="none" stroke="#000" stroke-width="10"/>', 1 - (30 / 50) ** 2 - (4 - Math.PI) * 25 / 2500],
        ['white on top', '<rect width="40" height="40"/><rect x="10" y="10" width="20" height="20" fill="#FFFFFF"/>', 0.75],
        ['all white', '<rect width="40" height="40" fill="white"/>', 1],
        ['use', '<defs><rect id="r" width="10" height="10"/></defs><use href="#r"/><use href="#r" x="30"/>', 0.5],
        ['evenodd', '<path fill-rule="evenodd" d="M0 0H40V40H0zM10 10H30V30H10z"/>', 0.75],
        ['hidden parts', '<rect width="10" height="10"/><rect width="90" height="50" display="none"/>', 1]
      ];
      for (const [name, svg, want] of cases) {
        const got = await share(svg);
        assert.ok(Math.abs(got - want) < 0.01, name + ': ' + got.toFixed(3) + ', expected ' + want.toFixed(3));
      }
      await assert.rejects(outline('hello'), /not an SVG/);
      await assert.rejects(outline('<svg xmlns="http://www.w3.org/2000/svg"><image href="a.png"/></svg>'), /photo/);
    },
    async 'Print Check'() {
      h.loadBlocks(w, cube(20, 20, 20));
      assert.equal(levels(S.printCheck(await h.render(w))), 'ooooo');
      h.loadBlocks(w, move(0, 0, 10, cube(30, 30, 30)) + move(50, 0, 40, cube(30, 30, 0.5)) + move(190, 0, 10, cube(30, 30, 30)));
      const r = S.printCheck(await h.render(w));
      assert.equal(levels(r), 'eeowwe');
      S.openPrintCheck();
      const named = (t) => [...d.querySelectorAll('#bs-print button')].filter((b) => b.textContent === t);
      named('Show me').forEach((b) => {
        b.click();
        assert.ok(d.getElementById('bs-print').classList.contains('folded'));
        named('Back to the list')[0].click();
      });
      assert.equal(d.querySelectorAll('#bs-print.folded, .bs-folded').length, 0);
      S.sitOnFloor();
      await h.waitFor(() => proc.hasSolid() && !proc.processing && proc.currentObject.getBounds()[0].z === 0, 8000, 'the model to drop');
      assert.deepEqual(Array.from(S.workspace.getTopBlocks(), (b) => b.type), ['bs_on_floor']);
      S.workspace.undo(false);
      assert.equal(S.workspace.getTopBlocks().length, 3);
      h.loadBlocks(w, move(0, 0, -5, cube(20, 20, 20)));
      assert.equal(levels(S.printCheck(await h.render(w)))[0], 'w');
    },
    'block search'() {
      const first = { hole: 'difference', ball: 'sphere', svg: 'bs_picture', move: 'translate', hollow: 'bs_shell' };
      Object.keys(first).forEach((q) => assert.equal(S.findBlocks(q)[0], first[q], q));
      assert.equal(S.findBlocks('xyzzy').length, 0);
    },
    'the Code tab shows the exported code'() {
      S.showCode();
      assert.equal(d.getElementById('bs-code').textContent, S.codeForOutput());
      assert.ok(d.querySelector('#bs-code .c-shape'));
    },
    'Big blocks'() {
      const link = d.getElementById('bs-big-blocks');
      link.click();
      assert.equal(S.workspace.scale, 1.25);
      link.click();
      assert.equal(S.workspace.scale, 1);
    },
    async 'a picked 2D part knows its block'() {
      h.loadBlocks(w, block('difference', inside('A', block('square', field('CENTERDROPDOWN', true) + num('XVAL', 20) + num('YVAL', 20))) + inside('MINUS0', block('circle', num('RAD', 5)))));
      const flat = await h.render(w);
      assert.equal(flat.blockParts.length, 2);
      assert.deepEqual(Array.from(S.shownTables.blocks, (id) => S.workspace.getBlockById(id).type), ['square', 'circle']);
      const v = proc.viewer;
      v.renderer.domElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400 });
      v.camera.position.set(0, 0, 60);
      v.camera.up.set(0, 1, 0);
      v.camera.aspect = 1;
      v.camera.lookAt(new w.THREE.Vector3(0, 0, 0));
      v.camera.updateProjectionMatrix();
      w.BlockPick.at(200, 200);
      assert.equal(w.Blockly.selected && w.Blockly.selected.type, 'circle');
      const edge = new w.THREE.Vector3(8, 8, 0.1).project(v.camera);
      w.BlockPick.at((edge.x + 1) * 200, (1 - edge.y) * 200);
      assert.equal(w.Blockly.selected && w.Blockly.selected.type, 'square');
    }
  };

  let bad = 0;
  for (const name of Object.keys(TESTS)) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue;
    try { await TESTS[name](); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + ': ' + e.message.split('\n').slice(0, 6).join(' ')); }
  }
  // Both are there without any of the added files: jsdom has no canvas, and upstream reads a
  // variable it never set.
  // The third is jsdom refusing to follow the download link of a saved file.
  const surprising = errors.filter((e) => !/getContext\(\)|width is not defined|navigation to another Document/.test(e));
  if (surprising.length) { bad++; console.log('FAIL page errors: ' + [...new Set(surprising)].join('\n').slice(0, 1500)); }
  console.log(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
