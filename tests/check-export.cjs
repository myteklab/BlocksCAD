// Builds each block in the app and in real OpenSCAD from the exported file, and compares.
//   NODE_PATH=<a node_modules with jsdom> node tests/check-export.cjs [part of a name]

const h = require('./harness.cjs');
const scad = require('./openscad.cjs');
const { num } = h;

const block = (type, inner) => `<block type="${type}">${inner || ''}</block>`;
const field = (name, value) => `<field name="${name}">${value}</field>`;
const inside = (name, xml) => `<statement name="${name}">${xml}</statement>`;
const value = (name, xml) => `<value name="${name}">${xml}</value>`;
const variable = (name) => block('variables_get', field('VAR', name));
const text = (t) => block('text', field('TEXT', t));
const cube = (x, y, z, centered) => block('cube', field('CENTERDROPDOWN', !!centered) + num('XVAL', x) + num('YVAL', y) + num('ZVAL', z));
const square = (x, y) => block('square', field('CENTERDROPDOWN', true) + num('XVAL', x) + num('YVAL', y));
const move = (x, y, z, xml) => block('translate', num('XVAL', x) + num('YVAL', y) + num('ZVAL', z) + inside('A', xml));
const extrude = (z, xml) => block('linearextrude', num('HEIGHT', z) + num('TWIST', 0) + num('XSCALE', 1) + num('YSCALE', 1) + inside('A', xml));
const list = (...items) => `<block type="lists_create_with"><mutation items="${items.length}"></mutation>${items.map((x, i) => value('ADD' + i, x)).join('')}</block>`;
const number = (n) => block('math_number', field('NUM', n));
const point = (x, y) => block('point_2d', num('X', x) + num('Y', y));

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><style>.a{fill:red}</style>' +
  '<rect class="a" width="100" height="50"/><circle cx="25" cy="25" r="10" fill="#fff"/><path d="M60 10h20v20h-20z" style="fill:white"/></svg>';

const CASES = {
  'round edges': block('bs_round_edges', num('RAD', 2) + inside('A', cube(20, 20, 20, true))),
  'sit on the floor': block('bs_on_floor', inside('A', move(9, 9, 9, cube(10, 20, 30)))),
  'hollow': { xml: block('bs_shell', field('OPEN', true) + num('THICK', 2) + inside('A', cube(20, 20, 20))), volume: false, note: /Hollow/ },
  'resize': block('bs_resize', num('XVAL', 40) + num('YVAL', 0) + num('ZVAL', 0) + inside('A', cube(20, 20, 20))),
  'offset': extrude(5, block('bs_offset', num('DIST', 1) + inside('A', square(4, 6)))),
  'flatten': extrude(5, block('bs_projection', inside('A', cube(20, 10, 5)))),
  'every Modify block': extrude(4, block('bs_offset', num('DIST', 1) + inside('A', block('bs_projection', inside('A',
    block('bs_on_floor', inside('A', block('bs_resize', num('XVAL', 30) + num('YVAL', 0) + num('ZVAL', 0) + inside('A',
      block('bs_round_edges', num('RAD', 1) + inside('A', cube(20, 20, 20)))))))))))),
  'copies in a line': block('bs_pattern_line', num('COUNT', 4) + num('GAP', 30) + inside('A', cube(10, 10, 10))),
  'copies in a circle': block('bs_pattern_circle', num('COUNT', 6) + num('RAD', 30) + inside('A', cube(10, 4, 4, true))),
  'copies in a circle, not turned': block('bs_pattern_circle', field('TURN', false) + num('COUNT', 6) + num('RAD', 30) + inside('A', cube(10, 4, 4, true))),
  'copies in a grid': block('bs_pattern_grid', num('COLS', 3) + num('GAPX', 15) + num('ROWS', 2) + num('GAPY', 20) + inside('A', cube(10, 10, 10))),
  'repeat': block('controls_repeat', field('VAR', 'i') + num('TIMES', 3) + inside('DO', block('translate',
    value('XVAL', block('math_arithmetic', field('OP', 'MULTIPLY') + value('A', variable('i')) + num('B', 20))) + num('YVAL', 0) + num('ZVAL', 0) + inside('A', cube(10, 10, 10))))),
  'for each': block('controls_forEach', field('VAR', 'k') + value('LIST', list(number(5), number(15), number(30))) +
    inside('DO', block('translate', value('XVAL', variable('k')) + num('YVAL', 0) + num('ZVAL', 0) + inside('A', cube(4, 4, 4))))),
  'item from a list, and its length': block('cube', field('CENTERDROPDOWN', false) +
    value('XVAL', block('lists_getIndex', value('VALUE', list(number(5), number(15), number(30))) + num('AT', 2))) +
    value('YVAL', block('lists_length', value('VALUE', list(number(5), number(15), number(30))))) + num('ZVAL', 4)),
  'part turn': block('rotateextrude', num('FACES', 40) + num('ANGLE', 90) + inside('A', move(10, 0, 0, square(4, 6)))),
  'full turn from an old project': block('rotateextrude', num('FACES', 40) + inside('A', move(10, 0, 0, square(4, 6)))),
  'shape from points': extrude(2, block('bs_polygon_points', value('POINTS', list(point(0, 0), point(20, 0), point(10, 15))))),
  // The app gives a small ball more sides than OpenSCAD's own rule does.
  'small sphere': { xml: block('sphere', num('RAD', 2)), off: 0.05 },
  'slider': block('bs_slider', field('VAR', 'wide') + field('MIN', 5) + field('MAX', 50) + field('START', 20)) +
    block('cube', field('CENTERDROPDOWN', false) + value('XVAL', variable('wide')) + num('YVAL', 5) + num('ZVAL', 5)),
  'slider with decimals': block('bs_slider', field('VAR', 'wide') + field('MIN', 0) + field('MAX', 2) + field('START', 0.5)) +
    block('cube', field('CENTERDROPDOWN', false) + value('XVAL', variable('wide')) + num('YVAL', 5) + num('ZVAL', 5)),
  // OpenSCAD has no Roboto here, so words are checked for a clean read, not for shape.
  'text': { xml: extrude(2, block('bs_text', field('CENTERDROPDOWN', 'right') + field('VALIGN', 'top') + field('SPACING', '1.5') + value('TEXT', text('Hi!')) + num('SIZE', 10))), words: true },
  'text box': { xml: block('bs_textbox', field('VAR', 'who') + field('TEXT', 'Bo')) + extrude(2, block('bs_text', field('CENTERDROPDOWN', 'false') + value('TEXT', variable('who')) + num('SIZE', 10))), words: true },
  'picture': { picture: true }
};

const near = (a, b, off) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * off);

(async () => {
  if (!scad.available()) { console.log('SKIPPED: OpenSCAD is not here. Set OPENSCAD_DIR.'); process.exit(2); }
  const { w } = await h.openPage();
  const S = w.Blockscad;
  let bad = 0;
  for (const name of Object.keys(CASES)) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue;
    const c = typeof CASES[name] === 'string' ? { xml: CASES[name] } : CASES[name];
    const problems = [];
    try {
      h.loadBlocks(w, c.picture ? extrude(3, block('bs_picture', num('WIDTH', 40))) : c.xml);
      if (c.picture) {
        const outline = await new Promise((yes, no) => S.readPicture(SVG, (e, o) => (e ? no(new Error(e)) : yes(o))));
        S.workspace.getAllBlocks().find((b) => b.type === 'bs_picture').setPicture_('logo.svg', outline);
      }
      const solid = await h.render(w);
      const code = S.codeForOutput();
      const got = await scad.run(code);
      const warnings = got.warnings.filter((x) => !(c.words && /Can't get font/.test(x)));
      const unknown = (code.match(/\bbs_\w+/g) || []).filter((n) => !new RegExp('(module|function) ' + n + '\\b').test(code));
      if (unknown.length) problems.push('not defined in the file: ' + unknown[0]);
      if (warnings.length) problems.push(warnings.join(' '));
      if (c.words) {
        if (!h.volume(solid)) problems.push('the app drew nothing');
      } else if (!got.ok) problems.push('OpenSCAD made nothing: ' + got.log.slice(-2).join(' '));
      else {
        const off = c.off || 0.02, mine = h.size(solid);
        if (!mine.every((v, i) => near(v, got.size[i], off))) problems.push('size ' + mine.map((v) => v.toFixed(2)) + ' and ' + got.size.map((v) => v.toFixed(2)));
        if (c.volume !== false && !near(h.volume(solid), got.volume, off)) problems.push('volume ' + h.volume(solid).toFixed(1) + ' and ' + got.volume.toFixed(1));
      }
      const notes = S.exportNotes.join(' ');
      if (c.note ? !c.note.test(notes) : notes) problems.push('notes: ' + (notes || 'none'));
    } catch (e) { problems.push(e.message); }
    if (problems.length) bad++;
    console.log((problems.length ? 'FAIL ' : 'ok   ') + name + (problems.length ? ': ' + problems.join('; ') : ''));
  }
  console.log(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
