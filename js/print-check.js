// Print Check: what a slicer would surprise a student with, said before the print is started.
// Mid-air parts, a model that floats or sinks, gaps, thin walls, overhangs and size.
//
// The checks and most of their words come from 3DMaker's print check, which adapted DabbleCAD's
// (github.com/DJMcNewgent/DabbleCAD, Apache-2.0). A finished BlocksCAD model is one solid, so
// this one is shorter: there are no overlapping shapes to see through.

(function () {
  var BED = 200;
  var MIN_WALL = 0.8; // two passes of a 0.4 mm nozzle
  var TOUCH = 0.05;
  var STEEP = -0.7072;

  // ---- geometry ----

  function read(csg) {
    var tri = [], tags = [], tv = [], points = [], ids = new Map();
    function weld(p) {
      var k = Math.round(p.x * 1000) + ',' + Math.round(p.y * 1000) + ',' + Math.round(p.z * 1000);
      var id = ids.get(k);
      if (id === undefined) {
        id = ids.size;
        ids.set(k, id);
        points.push(p.x, p.y, p.z);
      }
      return id;
    }
    csg.polygons.forEach(function (poly) {
      var v = poly.vertices, tag = poly.shared && poly.shared.blockTag;
      for (var i = 1; i + 1 < v.length; i++) {
        var three = [v[0].pos, v[i].pos, v[i + 1].pos], w = three.map(weld);
        if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
        three.forEach(function (p) { tri.push(p.x, p.y, p.z); });
        tv.push(w[0], w[1], w[2]);
        tags.push(tag === undefined ? -1 : tag);
      }
    });
    var g = { tri: Float64Array.from(tri), tv: tv, tags: tags, points: points, count: tags.length, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (var i = 0; i < tri.length; i++) {
      g.min[i % 3] = Math.min(g.min[i % 3], tri[i]);
      g.max[i % 3] = Math.max(g.max[i % 3], tri[i]);
    }
    return g;
  }

  // A box tree, so a ray tests the few triangles near it. Left child is always the next node.
  function buildTree(g) {
    var tri = g.tri, order = [], box = [], right = [], start = [], count = [];
    for (var t = 0; t < g.count; t++) order.push(t);
    function middle(t, k) { return tri[t * 9 + k] + tri[t * 9 + 3 + k] + tri[t * 9 + 6 + k]; }
    function build(lo, hi) {
      var id = start.length, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (var i = lo; i < hi; i++) for (var c = 0; c < 9; c++) {
        var v = tri[order[i] * 9 + c];
        if (v < b[c % 3]) b[c % 3] = v;
        if (v > b[c % 3 + 3]) b[c % 3 + 3] = v;
      }
      box.push(b); start.push(lo); count.push(hi - lo); right.push(-1);
      if (hi - lo <= 8) return id;
      var d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], k = d.indexOf(Math.max(d[0], d[1], d[2]));
      var part = order.slice(lo, hi).sort(function (p, q) { return middle(p, k) - middle(q, k); });
      for (i = lo; i < hi; i++) order[i] = part[i - lo];
      var mid = (lo + hi) >> 1;
      build(lo, mid);
      right[id] = build(mid, hi);
      return id;
    }
    build(0, g.count);
    g.tree = { order: order, box: box, right: right, start: start, count: count };
  }

  function hitsBox(b, o, inv, far) {
    var near = 0;
    for (var k = 0; k < 3; k++) {
      var a = (b[k] - o[k]) * inv[k], c = (b[k + 3] - o[k]) * inv[k];
      if (a > c) { var s = a; a = c; c = s; }
      if (a > near) near = a;
      if (c < far) far = c;
    }
    return near <= far + 1e-9;
  }

  function hitsTriangle(tri, t, o, d) {
    var i = t * 9;
    var ax = tri[i + 3] - tri[i], ay = tri[i + 4] - tri[i + 1], az = tri[i + 5] - tri[i + 2];
    var bx = tri[i + 6] - tri[i], by = tri[i + 7] - tri[i + 1], bz = tri[i + 8] - tri[i + 2];
    var px = d[1] * bz - d[2] * by, py = d[2] * bx - d[0] * bz, pz = d[0] * by - d[1] * bx;
    var det = ax * px + ay * py + az * pz;
    if (Math.abs(det) < 1e-12) return -1;
    var sx = o[0] - tri[i], sy = o[1] - tri[i + 1], sz = o[2] - tri[i + 2];
    var u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) return -1;
    var qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax;
    var v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) return -1;
    return (bx * qx + by * qy + bz * qz) / det;
  }

  function cast(g, o, d, skip) {
    var h = g.tree, inv = [1 / d[0], 1 / d[1], 1 / d[2]], best = Infinity, hit = -1, todo = [0];
    while (todo.length) {
      var n = todo.pop();
      if (!hitsBox(h.box[n], o, inv, best)) continue;
      if (h.right[n] >= 0) { todo.push(n + 1, h.right[n]); continue; }
      for (var i = h.start[n]; i < h.start[n] + h.count[n]; i++) {
        if (h.order[i] === skip) continue;
        var at = hitsTriangle(g.tri, h.order[i], o, d);
        if (at > 0 && at < best) { best = at; hit = h.order[i]; }
      }
    }
    return { distance: best, triangle: hit };
  }

  function normal(T, t) {
    var o = t * 9;
    var ax = T[o + 3] - T[o], ay = T[o + 4] - T[o + 1], az = T[o + 5] - T[o + 2];
    var bx = T[o + 6] - T[o], by = T[o + 7] - T[o + 1], bz = T[o + 8] - T[o + 2];
    return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  }

  // Triangles joined by a shared corner, each group with its box and signed volume. A hollow's
  // inner wall is a group too, inside out, and is not a part.
  function pieces(g) {
    var parent = [];
    for (var i = 0; i < g.points.length / 3; i++) parent.push(i);
    function find(k) {
      while (parent[k] !== k) k = parent[k] = parent[parent[k]];
      return k;
    }
    for (var t = 0; t < g.count; t++) {
      parent[find(g.tv[t * 3])] = find(g.tv[t * 3 + 1]);
      parent[find(g.tv[t * 3 + 1])] = find(g.tv[t * 3 + 2]);
    }
    var out = new Map(), T = g.tri;
    for (t = 0; t < g.count; t++) {
      var root = find(g.tv[t * 3]), p = out.get(root), o = t * 9;
      if (!p) out.set(root, p = { minZ: Infinity, volume: 0, tris: [] });
      p.minZ = Math.min(p.minZ, T[o + 2], T[o + 5], T[o + 8]);
      p.volume += T[o] * (T[o + 4] * T[o + 8] - T[o + 5] * T[o + 7]) - T[o + 1] * (T[o + 3] * T[o + 8] - T[o + 5] * T[o + 6]) + T[o + 2] * (T[o + 3] * T[o + 7] - T[o + 4] * T[o + 6]);
      p.tris.push(t);
    }
    return Array.from(out.values()).filter(function (p) { return p.volume > 0; });
  }

  // Edges used an odd number of times. csg.js leaves a long edge against two short ones, so an
  // open edge is cut at every open corner lying on it before it counts.
  function openEdges(g) {
    var uses = new Map(), P = g.points, BIG = 4194304;
    function use(map, a, b) {
      var k = a < b ? a * BIG + b : b * BIG + a;
      map.set(k, (map.get(k) || 0) + 1);
    }
    for (var t = 0; t < g.count; t++) for (var c = 0; c < 3; c++) use(uses, g.tv[t * 3 + c], g.tv[t * 3 + (c + 1) % 3]);
    var open = [], corners = new Set();
    uses.forEach(function (n, k) {
      if (n % 2 === 0) return;
      open.push(k);
      corners.add(Math.floor(k / BIG));
      corners.add(k % BIG);
    });
    // Past this many it is not going to come out sealed, and the search below is quadratic.
    if (open.length > 4000) return open.length;
    var cut = new Map();
    open.forEach(function (k) {
      var a = Math.floor(k / BIG), b = k % BIG;
      var d = [0, 1, 2].map(function (i) { return P[b * 3 + i] - P[a * 3 + i]; }), len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      var on = [];
      corners.forEach(function (v) {
        if (v === a || v === b) return;
        var e = [0, 1, 2].map(function (i) { return P[v * 3 + i] - P[a * 3 + i]; });
        var s = (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / len;
        if (s < 1e-6 || s > 1 - 1e-6) return;
        if (Math.hypot(e[0] - s * d[0], e[1] - s * d[1], e[2] - s * d[2]) < 1e-3) on.push([s, v]);
      });
      on.sort(function (m, n) { return m[0] - n[0]; });
      var from = a;
      on.forEach(function (x) { use(cut, from, x[1]); from = x[1]; });
      use(cut, from, b);
    });
    var gaps = 0;
    cut.forEach(function (n) { if (n % 2) gaps++; });
    return gaps;
  }

  function survey(g) {
    var out = { thinnest: Infinity, thin: [], thinArea: 0, sampled: 0, over: [], overArea: 0, area: 0 };
    var every = Math.max(1, Math.floor(g.count / 3000)), T = g.tri, floor = g.min[2];
    for (var t = 0; t < g.count; t++) {
      var o = t * 9, n = normal(T, t), len = Math.hypot(n[0], n[1], n[2]);
      if (len < 1e-9) continue;
      n = n.map(function (v) { return v / len; });
      var area = len / 2, mid = [0, 1, 2].map(function (k) { return (T[o + k] + T[o + 3 + k] + T[o + 6 + k]) / 3; });
      out.area += area;
      if (n[2] < STEEP && mid[2] - floor > 0.15) {
        out.over.push(t);
        out.overArea += area;
      }
      if (t % every) continue;
      var hit = cast(g, mid.map(function (v, k) { return v - n[k] * 1e-3; }), n.map(function (v) { return -v || 1e-12; }), t);
      if (hit.triangle < 0) continue;
      // A wall has a back that faces the other way. Beside a sharp corner the ray meets the next
      // face after a hair, and that is a corner and not a wall.
      var back = normal(T, hit.triangle), d = hit.distance + 1e-3;
      if ((back[0] * n[0] + back[1] * n[1] + back[2] * n[2]) / Math.hypot(back[0], back[1], back[2]) > -0.7) continue;
      out.sampled += area;
      if (d < out.thinnest) out.thinnest = d;
      if (d < MIN_WALL) { out.thin.push(t); out.thinArea += area; }
    }
    return out;
  }

  function mm(n) { return n.toFixed(Math.abs(n) < 10 ? 1 : 0); }

  // A CSG to [{ level: 'ok' | 'warn' | 'error', title, detail, fix, tris }]
  function check(csg) {
    var g = read(csg), items = [];
    if (!g.count) return { items: [{ level: 'error', title: 'Nothing to print', detail: 'Add a shape first.' }], geometry: g };
    buildTree(g);
    var low = g.min[2];
    if (low > TOUCH) items.push({ level: 'error', title: 'The model floats ' + mm(low) + ' mm above the bed', detail: 'The first layers would have nothing to stick to.', fix: true });
    else if (low < -TOUCH) items.push({ level: 'warn', title: 'The model sinks ' + mm(-low) + ' mm below the bed', detail: 'The slicer cuts off what is below the bed, or lifts the whole model.', fix: true });
    else items.push({ level: 'ok', title: 'It sits on the bed' });

    var gaps = openEdges(g);
    var parts = pieces(g);
    var air = parts.filter(function (p) { return p.minZ > low + TOUCH; });
    // With gaps, a part can look loose only because its seam is one of them.
    if (air.length && !gaps) {
      items.push({
        level: 'error', title: air.length === 1 ? '1 part is in mid-air' : air.length + ' parts are in mid-air',
        detail: 'Nothing is under ' + (air.length === 1 ? 'it' : 'them') + ', so the printer would lay plastic on thin air. Move ' + (air.length === 1 ? 'it' : 'them') + ' down or join to the rest.',
        tris: [].concat.apply([], air.map(function (p) { return p.tris; }))
      });
    } else if (parts.length > 1 && !gaps) items.push({ level: 'ok', title: parts.length + ' separate parts, all on the bed', detail: 'They print as loose pieces.' });

    if (gaps) items.push({ level: 'warn', title: 'The surface has gaps', detail: 'Most slicers repair small ones. An imported model is the usual cause.' });
    else items.push({ level: 'ok', title: 'The surface is sealed' });

    var s = survey(g);
    if (s.thinnest < MIN_WALL && s.thinArea / s.sampled > 0.002) {
      items.push({
        level: 'warn', title: 'Thin walls: as little as ' + s.thinnest.toFixed(2) + ' mm',
        detail: 'Thinner than ' + MIN_WALL + ' mm, two passes of a normal nozzle, may not print or may snap.', tris: s.thin
      });
    } else items.push({ level: 'ok', title: 'The walls are thick enough' });

    if (s.overArea > 20 && s.overArea / s.area > 0.02) {
      items.push({
        level: 'warn', title: 'Overhangs: about ' + (s.overArea / 100).toFixed(1) + ' cm² needs support',
        detail: 'These faces point down with nothing under them, so they droop. Turn on supports, or turn the model so a flat side is down.', tris: s.over
      });
    } else items.push({ level: 'ok', title: 'No big overhangs' });

    var size = [0, 1, 2].map(function (k) { return g.max[k] - g.min[k]; });
    var dims = size.map(mm).join(' x ') + ' mm';
    if (size.every(function (v) { return v <= BED + 0.01; })) items.push({ level: 'ok', title: 'It fits a ' + BED + ' mm printer (' + dims + ')' });
    else items.push({ level: 'error', title: 'Too big for a ' + BED + ' mm printer (' + dims + ')', detail: 'Make it smaller, or print it in pieces.' });
    return { items: items, geometry: g };
  }
  Blockscad.printCheck = check;

  // ---- one-click fix ----

  // Every shape goes into one block, so parts that were lined up with each other stay that way.
  function sitOnFloor() {
    var ws = Blockscad.workspace;
    var stacks = ws.getTopBlocks(true).filter(function (b) {
      return b.previousConnection && !b.disabled && Blockscad.stackIsShape(b);
    });
    if (!stacks.length) return;
    Blockly.Events.setGroup(true);
    try {
      var at = stacks[0].getRelativeToSurfaceXY();
      var xml = Blockly.Xml.textToDom('<xml><block type="bs_on_floor">' + (stacks.length > 1 ? '<mutation plus="' + (stacks.length - 1) + '"></mutation>' : '') + '</block></xml>').firstChild;
      var wrap = Blockly.Xml.domToBlock(xml, ws);
      wrap.moveBy(at.x, at.y);
      stacks.forEach(function (b, i) { wrap.getInput(i ? 'PLUS' + i : 'A').connection.connect(b.previousConnection); });
      wrap.select();
    } finally {
      Blockly.Events.setGroup(false);
    }
    runAfterRender = true;
    Blockscad.doRender();
  }
  Blockscad.sitOnFloor = sitOnFloor;

  // ---- the panel ----

  var panel = null, marks = null, runAfterRender = false;

  function viewer() { return Blockscad.gProcessor && Blockscad.gProcessor.viewer; }

  function unmark() {
    if (!marks) return;
    if (marks.parent) marks.parent.remove(marks);
    marks.geometry.dispose();
    marks.material.dispose();
    marks = null;
    if (viewer().onDraw) viewer().onDraw();
  }

  // The list covers most of the model, so it folds down to one line while a part is marked.
  function fold(title) {
    var line = document.createElement('div');
    line.className = 'bs-folded';
    var words = document.createElement('b');
    words.textContent = title;
    line.appendChild(words);
    line.appendChild(button('Back to the list', function () {
      unmark();
      line.remove();
      panel.classList.remove('folded');
    }));
    panel.appendChild(line);
    panel.classList.add('folded');
  }

  function showMe(g, tris) {
    unmark();
    var v = viewer(), geo = new THREE.Geometry(), votes = {}, best = -1;
    tris.forEach(function (t) {
      for (var c = 0; c < 3; c++) geo.vertices.push(new THREE.Vector3(g.tri[t * 9 + c * 3], g.tri[t * 9 + c * 3 + 1], g.tri[t * 9 + c * 3 + 2]));
      var k = geo.vertices.length;
      geo.faces.push(new THREE.Face3(k - 3, k - 2, k - 1));
      var tag = g.tags[t];
      votes[tag] = (votes[tag] || 0) + 1;
      if (tag >= 0 && !(votes[best] >= votes[tag])) best = tag;
    });
    // The block first, because lighting it up repaints the model under the marks.
    var block = best >= 0 && window.BlockPick && BlockPick.blockForTag(best);
    if (block) BlockPick.show(block);
    marks = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xff3b30, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false
    }));
    marks.position.copy(v.mesh.position);
    marks.quaternion.copy(v.mesh.quaternion);
    marks.scale.copy(v.mesh.scale);
    v.mesh.parent.add(marks);
    if (v.onDraw) v.onDraw();
  }

  function button(text, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'bs-btn';
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  function close() {
    unmark();
    if (panel) panel.remove();
    panel = null;
  }

  function solidNow() {
    var obj = Blockscad.gProcessor.currentObject;
    return Blockscad.gProcessor.hasSolid() && obj instanceof CSG ? obj : null;
  }

  function open() {
    close();
    var csg = solidNow();
    if (!csg) return Blockscad.tell(Blockscad.gProcessor.hasSolid() ? 'This is a flat shape. Put it in a linear extrude, then check it.' : 'Draw a model first, then check it.');
    var result = check(csg);
    panel = document.createElement('div');
    panel.id = 'bs-print';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Print Check');
    var problems = result.items.filter(function (i) { return i.level !== 'ok'; }).length;
    var h = document.createElement('h4');
    h.textContent = problems ? (problems === 1 ? '1 thing to look at before printing' : problems + ' things to look at before printing') : 'Ready to print';
    panel.appendChild(h);
    var x = button('Close', close);
    x.classList.add('bs-close');
    panel.appendChild(x);
    result.items.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'bs-row';
      var mark = document.createElement('span');
      mark.className = 'bs-mark ' + item.level;
      mark.textContent = { ok: 'OK', warn: 'Look', error: 'Fix' }[item.level];
      row.appendChild(mark);
      var words = document.createElement('div'), title = document.createElement('b');
      title.textContent = item.title;
      words.appendChild(title);
      if (item.detail) words.appendChild(document.createTextNode(item.detail));
      row.appendChild(words);
      if (item.tris) row.appendChild(button('Show me', function () {
        showMe(result.geometry, item.tris);
        fold(item.title);
      }));
      if (item.fix) row.appendChild(button('Sit it on the floor', sitOnFloor));
      panel.appendChild(row);
    });
    if (Blockscad.host.sendToPrinter) {
      var send = button('Send to 3D Printer Sim', function () {
        send.disabled = true;
        send.textContent = 'Sending...';
        Promise.resolve().then(function () {
          return Blockscad.host.sendToPrinter(csg.toStlBinary(), $('#project-name').val() || 'BlocksCAD model');
        }).then(function (r) {
          Blockscad.tell(r && r.message || 'Sent.');
        }, function (e) {
          Blockscad.tell(e && e.message || 'It could not be sent. Try again.');
        }).then(function () {
          send.disabled = false;
          send.textContent = 'Send to 3D Printer Sim';
        });
      });
      panel.appendChild(send);
    }
    Blockscad.viewDock().appendChild(panel);
  }
  Blockscad.openPrintCheck = open;

  function addButton() {
    if (!Blockscad.viewButtons || document.getElementById('bs-print-check')) return;
    var b = button('Print Check', function () { if (panel) close(); else open(); });
    b.id = 'bs-print-check';
    Blockscad.viewButtons.appendChild(b);
  }
  window.addEventListener('bs-view-buttons', addButton);

  window.addEventListener('load', function () {
    document.body.addEventListener('renderDone', function () {
      var again = panel || runAfterRender;
      runAfterRender = false;
      unmark();
      if (!again) return;
      if (solidNow()) open();
      else close();
    });
  });
})();
