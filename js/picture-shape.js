// Shape from picture: an SVG the student owns becomes a 2D shape at a chosen width.
//
// The file is read once, when it is picked. Only its outlines are kept, inside the block, so the
// project opens anywhere and nothing from the file itself is ever put on the page.

(function () {
  var OS = Blockly.OpenSCAD;
  var X = Blockscad.ExtraBlocks;
  var MAX_POINTS = 200000;

  // ---- reading an SVG ----

  function multiply(m, n) {
    return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  }

  function transformOf(text) {
    var m = [1, 0, 0, 1, 0, 0];
    (text || '').replace(/(\w+)\s*\(([^)]*)\)/g, function (all, name, args) {
      var a = numbers(args), t = Math.PI / 180;
      if (name === 'matrix' && a.length === 6) m = multiply(m, a);
      if (name === 'translate') m = multiply(m, [1, 0, 0, 1, a[0] || 0, a[1] || 0]);
      if (name === 'scale') m = multiply(m, [a[0], 0, 0, a.length > 1 ? a[1] : a[0], 0, 0]);
      if (name === 'skewX') m = multiply(m, [1, 0, Math.tan(a[0] * t), 1, 0, 0]);
      if (name === 'skewY') m = multiply(m, [1, Math.tan(a[0] * t), 0, 1, 0, 0]);
      if (name === 'rotate') {
        var c = Math.cos(a[0] * t), s = Math.sin(a[0] * t), x = a[1] || 0, y = a[2] || 0;
        m = multiply(multiply(multiply(m, [1, 0, 0, 1, x, y]), [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -x, -y]);
      }
    });
    return m;
  }

  function numbers(text) {
    return (String(text || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
  }

  // Path data to a list of { points, closed }. Curves become short straight lines.
  function readPath(d) {
    var out = [], pts = null, x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, last = '';
    var tokens = String(d || '').match(/[a-z][^a-z]*/gi) || [];
    // "e" in 1e-5 is a number, not a command, so put those pieces back together.
    tokens = tokens.reduce(function (list, t) {
      if (/^e/i.test(t) && list.length) list[list.length - 1] += t;
      else list.push(t);
      return list;
    }, []);
    function start() { if (!pts) { pts = [[x, y]]; out.push({ points: pts, closed: false }); } }
    function lineTo(nx, ny) { start(); pts.push([nx, ny]); x = nx; y = ny; }
    function cubic(a, b, c, e, nx, ny) {
      start();
      for (var i = 1, x0 = x, y0 = y; i <= 12; i++) {
        var t = i / 12, u = 1 - t;
        pts.push([u * u * u * x0 + 3 * u * u * t * a + 3 * u * t * t * c + t * t * t * nx, u * u * u * y0 + 3 * u * u * t * b + 3 * u * t * t * e + t * t * t * ny]);
      }
      cx = c; cy = e; x = nx; y = ny;
    }
    tokens.forEach(function (token) {
      var cmd = token[0], rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
      // Arc flags may be written with nothing between them: a5 5 0 01.5.5
      var a = C === 'A' ? arcNumbers(token.slice(1)) : numbers(token.slice(1));
      var size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[C];
      if (size === undefined) return;
      if (C === 'Z') {
        if (pts) out[out.length - 1].closed = true;
        pts = null; x = sx; y = sy; last = 'Z';
        return;
      }
      for (var i = 0; i + size <= a.length; i += size) {
        var ox = rel ? x : 0, oy = rel ? y : 0, p = a.slice(i, i + size);
        if (C === 'M' && i === 0) { x = sx = ox + p[0]; y = sy = oy + p[1]; pts = null; }
        else if (C === 'M' || C === 'L') lineTo(ox + p[0], oy + p[1]);
        else if (C === 'H') lineTo(ox + p[0], y);
        else if (C === 'V') lineTo(x, oy + p[0]);
        else if (C === 'C') cubic(ox + p[0], oy + p[1], ox + p[2], oy + p[3], ox + p[4], oy + p[5]);
        else if (C === 'S') {
          var s = last === 'C' || last === 'S';
          cubic(s ? 2 * x - cx : x, s ? 2 * y - cy : y, ox + p[0], oy + p[1], ox + p[2], oy + p[3]);
        } else if (C === 'Q' || C === 'T') {
          var q = last === 'Q' || last === 'T';
          var qx = C === 'Q' ? ox + p[0] : (q ? 2 * x - cx : x), qy = C === 'Q' ? oy + p[1] : (q ? 2 * y - cy : y);
          var ex = ox + p[size - 2], ey = oy + p[size - 1];
          cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), ex + 2 / 3 * (qx - ex), ey + 2 / 3 * (qy - ey), ex, ey);
          cx = qx; cy = qy;
        } else if (C === 'A') {
          start();
          arc(x, y, p[0], p[1], p[2], p[3], p[4], ox + p[5], oy + p[6]).forEach(function (v) { pts.push(v); });
          x = ox + p[5]; y = oy + p[6];
        }
        last = C;
      }
    });
    return out;
  }

  function arcNumbers(text) {
    var out = [], rest = text;
    while (true) {
      var flag = out.length % 7 === 3 || out.length % 7 === 4;
      var m = (flag ? /^[\s,]*([01])/ : /^[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i).exec(rest);
      if (!m) return out;
      out.push(Number(m[1]));
      rest = rest.slice(m[0].length);
    }
  }

  // SVG 1.1 appendix F.6.5: endpoints to center.
  function arc(x1, y1, rx, ry, turn, large, sweep, x2, y2) {
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x2, y2]];
    var f = turn * Math.PI / 180, c = Math.cos(f), s = Math.sin(f);
    var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, px = c * dx + s * dy, py = -s * dx + c * dy;
    var grow = px * px / (rx * rx) + py * py / (ry * ry);
    if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow); }
    var k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px)));
    if (!!large === !!sweep) k = -k;
    var qx = k * rx * py / ry, qy = -k * ry * px / rx;
    var mx = c * qx - s * qy + (x1 + x2) / 2, my = s * qx + c * qy + (y1 + y2) / 2;
    var from = Math.atan2((py - qy) / ry, (px - qx) / rx), by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
    if (sweep && by < 0) by += 2 * Math.PI;
    if (!sweep && by > 0) by -= 2 * Math.PI;
    var n = Math.max(2, Math.ceil(Math.abs(by) / (Math.PI / 18))), out = [];
    for (var i = 1; i <= n; i++) {
      var a = from + by * i / n;
      out.push([mx + rx * Math.cos(a) * c - ry * Math.sin(a) * s, my + rx * Math.cos(a) * s + ry * Math.sin(a) * c]);
    }
    out[n - 1] = [x2, y2];
    return out;
  }

  function attr(el, name) { return parseFloat(el.getAttribute(name)) || 0; }

  function ellipse(cx, cy, rx, ry) {
    var pts = [];
    for (var i = 0; i < 48; i++) pts.push([cx + rx * Math.cos(i * Math.PI / 24), cy + ry * Math.sin(i * Math.PI / 24)]);
    return [{ points: pts, closed: true }];
  }

  function linesOf(el, tag) {
    if (tag === 'path') return readPath(el.getAttribute('d'));
    if (tag === 'circle') return ellipse(attr(el, 'cx'), attr(el, 'cy'), attr(el, 'r'), attr(el, 'r'));
    if (tag === 'ellipse') return ellipse(attr(el, 'cx'), attr(el, 'cy'), attr(el, 'rx'), attr(el, 'ry'));
    if (tag === 'line') return [{ points: [[attr(el, 'x1'), attr(el, 'y1')], [attr(el, 'x2'), attr(el, 'y2')]], closed: false }];
    if (tag === 'polygon' || tag === 'polyline') {
      var n = numbers(el.getAttribute('points')), pts = [];
      for (var i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
      return [{ points: pts, closed: tag === 'polygon' }];
    }
    if (tag === 'rect') {
      var x = attr(el, 'x'), y = attr(el, 'y'), w = attr(el, 'width'), h = attr(el, 'height');
      var rx = attr(el, 'rx') || attr(el, 'ry'), ry = attr(el, 'ry') || rx;
      if (!(w > 0 && h > 0)) return [];
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (!rx || !ry) return [{ points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }];
      var a = 'A' + rx + ' ' + ry + ' 0 0 1 ';
      return readPath('M' + (x + rx) + ' ' + y + 'H' + (x + w - rx) + a + (x + w) + ' ' + (y + ry) + 'V' + (y + h - ry) + a + (x + w - rx) + ' ' + (y + h) +
        'H' + (x + rx) + a + x + ' ' + (y + h - ry) + 'V' + (y + ry) + a + (x + rx) + ' ' + y + 'Z');
    }
    return [];
  }

  // 'none', 'paper' (white, which counts as nothing being there) or 'ink'.
  function paint(value) {
    var v = String(value).trim().toLowerCase();
    if (v === 'none' || v === 'transparent') return 'none';
    if (v === 'white') return 'paper';
    var hex = /^#([0-9a-f]{3,8})$/.exec(v), rgb = null;
    if (hex) {
      var h = hex[1];
      rgb = (h.length < 6 ? [h[0] + h[0], h[1] + h[1], h[2] + h[2]] : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)]).map(function (p) { return parseInt(p, 16); });
      var alpha = h.length === 4 ? h[3] : (h.length === 8 ? h.slice(6) : 'f');
      if (parseInt(alpha, 16) === 0) return 'none';
    } else if (/^rgba?\(/.test(v)) {
      var n = numbers(v);
      if (n.length > 3 && n[3] === 0) return 'none';
      rgb = n.slice(0, 3).map(function (c) { return /%/.test(v) ? c * 2.55 : c; });
    }
    return rgb && Math.min.apply(null, rgb) >= 245 ? 'paper' : 'ink';
  }

  var KEPT = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'display', 'visibility', 'opacity', 'fill-opacity', 'stroke-opacity'];

  // Drawing programs put colors in attributes, in style="", or in classes. All three are read.
  function readStyles(root) {
    var classes = {};
    [].forEach.call(root.getElementsByTagName('style'), function (style) {
      style.textContent.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{([^{}]*)\}/g, function (all, names, body) {
        names.split(',').forEach(function (n) {
          var m = /^\s*\.([\w-]+)\s*$/.exec(n);
          if (m) classes[m[1]] = (classes[m[1]] || '') + ';' + body;
        });
      });
    });
    return function (el, from) {
      var now = {};
      KEPT.forEach(function (k) {
        now[k] = from[k];
        // These two are not passed down, they multiply. Zero anywhere hides what is inside.
        var own = el.getAttribute(k);
        if (own !== null) now[k] = own;
      });
      var css = (el.getAttribute('class') || '').split(/\s+/).map(function (c) { return classes[c] || ''; }).join(';') + ';' + (el.getAttribute('style') || '');
      css.split(';').forEach(function (rule) {
        var at = rule.indexOf(':'), k = rule.slice(0, at).trim().toLowerCase();
        if (at > 0 && KEPT.indexOf(k) >= 0) now[k] = rule.slice(at + 1).replace('!important', '').trim();
      });
      return now;
    };
  }

  // A line with width, as one rounded sausage for each piece of it.
  function strokePolygons(points, closed, r) {
    var out = [], n = points.length;
    for (var i = 0; i < (closed ? n : n - 1) || (n === 1 && i === 0); i++) {
      var a = points[i], b = points[(i + 1) % n], angle = Math.atan2(b[1] - a[1], b[0] - a[0]), pts = [];
      for (var k = 0; k <= 8; k++) pts.push([b[0] + r * Math.cos(angle - Math.PI / 2 + k * Math.PI / 8), b[1] + r * Math.sin(angle - Math.PI / 2 + k * Math.PI / 8)]);
      for (k = 0; k <= 8; k++) pts.push([a[0] + r * Math.cos(angle + Math.PI / 2 + k * Math.PI / 8), a[1] + r * Math.sin(angle + Math.PI / 2 + k * Math.PI / 8)]);
      out.push(pts);
    }
    return out;
  }

  // An SVG's text to layers for flattenPicture (js/extra-modules.js), bottom layer first.
  function readSvg(text) {
    var doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    var root = doc.documentElement;
    if (!root || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('That file is not an SVG picture.');
    var styleOf = readStyles(root), layers = [], count = 0, photos = 0;

    function add(ink, rule, polygons) {
      polygons = polygons.filter(function (p) { return p.length >= 3; });
      if (!polygons.length) return;
      polygons.forEach(function (p) { count += p.length; });
      if (count > MAX_POINTS) throw new Error('That picture has too much detail. Try a simpler one.');
      layers.push({ add: ink, rule: rule, polygons: polygons });
    }

    function visit(el, m, from, depth) {
      var tag = el.localName;
      if (depth > 40 || ['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker', 'style', 'title', 'metadata'].indexOf(tag) >= 0) return;
      var st = styleOf(el, from);
      if (st.display === 'none' || Number(el.getAttribute('opacity') || 1) === 0 || st.opacity === '0') return;
      m = multiply(m, transformOf(el.getAttribute('transform')));
      if (tag === 'image') photos++;
      if (tag === 'use') {
        var id = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').slice(1);
        var target = id && doc.getElementById(id);
        if (!target || target.contains(el)) return;
        m = multiply(m, [1, 0, 0, 1, attr(el, 'x'), attr(el, 'y')]);
        if (target.localName === 'symbol') [].forEach.call(target.children, function (c) { visit(c, m, st, depth + 1); });
        else visit(target, m, st, depth + 1);
        return;
      }
      var lines = linesOf(el, tag);
      if (lines.length && st.visibility !== 'hidden') {
        // SVG's y goes down the page and a drawing's goes up.
        lines.forEach(function (l) {
          l.points = l.points.map(function (p) { return [m[0] * p[0] + m[2] * p[1] + m[4], -(m[1] * p[0] + m[3] * p[1] + m[5])]; });
        });
        var fill = st['fill-opacity'] === '0' ? 'none' : paint(st.fill === undefined ? 'black' : st.fill);
        if (fill !== 'none' && tag !== 'line') {
          add(fill === 'ink', st['fill-rule'] === 'evenodd' ? 'EvenOdd' : 'NonZero', lines.map(function (l) { return l.points; }));
        }
        var stroke = st['stroke-opacity'] === '0' ? 'none' : paint(st.stroke === undefined ? 'none' : st.stroke);
        var width = st['stroke-width'] === undefined ? 1 : parseFloat(st['stroke-width']);
        if (stroke !== 'none' && width > 0) {
          var r = width / 2 * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
          lines.forEach(function (l) { add(stroke === 'ink', 'NonZero', strokePolygons(l.points, l.closed, r)); });
        }
      }
      [].forEach.call(el.children, function (c) { visit(c, m, st, depth + 1); });
    }
    visit(root, [1, 0, 0, 1, 0, 0], {}, 0);
    if (!layers.length) throw new Error(photos ? 'That SVG only has a photo inside it. Pick one that was drawn with shapes.' : 'That picture has no shapes in it.');
    return layers;
  }

  // text -> cb(error, { w, c })
  Blockscad.readPicture = function (text, cb) {
    var layers;
    try { layers = readSvg(text); } catch (e) { return cb(e.message); }
    Blockscad.flattenPicture(layers, function (err, outline) {
      if (err || outline) return cb(err, outline);
      // Everything was white: a white drawing on a see-through page. Then white is the ink.
      Blockscad.flattenPicture(layers.map(function (l) { return { add: true, rule: l.rule, polygons: l.polygons }; }), function (err2, white) {
        cb(err2 || (white ? null : 'That picture has no filled shapes in it.'), white);
      });
    });
  };

  // ---- the block ----

  function fromThisComputer(cb) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.svg,image/svg+xml';
    input.addEventListener('change', function () {
      var file = input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { cb({ name: file.name, text: reader.result }); };
      reader.readAsText(file);
    });
    input.click();
  }

  function mutationText(block) {
    var m = block.mutationToDom();
    return m ? Blockly.Xml.domToText(m) : '';
  }

  function pickFor(block) {
    (Blockscad.host.pickSvg || fromThisComputer)(function (file) {
      if (file.error) return Blockscad.tell(file.error);
      Blockscad.readPicture(file.text, function (err, outline) {
        if (err) return Blockscad.tell(err);
        if (!block.workspace) return;
        var before = mutationText(block);
        block.setPicture_(file.name, outline);
        // Said out loud so that undo, the unsaved mark and auto-render all hear about it.
        Blockly.Events.fire(new Blockly.Events.Change(block, 'mutation', null, before, mutationText(block)));
      });
    });
  }

  Blockly.Blocks.bs_picture = {
    init: function () {
      this.category = 'PRIMITIVE_CAG';
      this.setColour(Blockscad.Toolbox.HEX_2D_PRIMITIVE);
      var self = this;
      var pick = new Blockly.FieldButton('pick an SVG');
      pick.showEditor_ = function () { pickFor(self); };
      this.appendDummyInput().appendField('shape from picture').appendField(pick, 'PICK');
      X.numberInput(this, 'WIDTH', 'width');
      this.setInputsInline(true);
      this.setPreviousStatement(true, 'CAG');
      this.setTooltip('Turns an SVG picture into a flat shape this wide. White counts as empty. Put it in a linear extrude to make it 3D.');
    },
    setPicture_: function (name, outline) {
      this.picture_ = outline ? { name: name, outline: outline } : null;
      this.setFieldValue(outline ? (name.length > 24 ? name.slice(0, 21) + '...' : name) : 'pick an SVG', 'PICK');
      if (this.rendered) this.render();
    },
    mutationToDom: function () {
      if (!this.picture_) return null;
      var m = document.createElement('mutation');
      m.setAttribute('file', this.picture_.name);
      m.setAttribute('outline', JSON.stringify(this.picture_.outline));
      return m;
    },
    domToMutation: function (xml) {
      var outline = null;
      try { outline = JSON.parse(xml.getAttribute('outline')); } catch (e) {}
      var good = outline && outline.w > 0 && outline.c instanceof Array && outline.c.every(function (c) { return c instanceof Array && c.every(isFinite); });
      this.setPicture_(xml.getAttribute('file') || 'picture.svg', good ? outline : null);
    }
  };

  OS.bs_picture = function (block) {
    var width = X.positive(block, 'WIDTH', 40);
    var pic = block.picture_;
    if (!pic) {
      Blockscad.missingFields.push(block.id);
      return '';
    }
    if (Blockscad.renderingNow) {
      return 'bs_picture(n=' + (Blockscad.renderTables.pictures.push(pic.outline) - 1) + ', width=' + width + ');';
    }
    // The outline itself, not import("file.svg"): OpenSCAD ignores an SVG's colors, so white
    // parts would come back solid, and the picture would have to travel with the file.
    var points = [], paths = [];
    pic.outline.c.forEach(function (flat) {
      var path = [];
      for (var i = 0; i < flat.length; i += 2) path.push(points.push('[' + flat[i] + ',' + flat[i + 1] + ']') - 1);
      paths.push('[' + path.join(',') + ']');
    });
    var name = X.addPictureModule('// The outline of ' + pic.name.replace(/[\r\n]/g, ' ') + '\n' +
      'module NAME() polygon(points=[' + points.join(',') + '], paths=[' + paths.join(',') + ']);');
    return 'scale([' + width + '/' + pic.outline.w + ', ' + width + '/' + pic.outline.w + ']) ' + name + '();';
  };

  X.addToToolbox(function (xml, T) {
    var block = '<block type="bs_picture">' + X.shadow('WIDTH', 40) + '</block>';
    return X.addToCategory(X.addToCategory(xml, T.cat2D, block), T.cat2DTriangles, block);
  });
})();
