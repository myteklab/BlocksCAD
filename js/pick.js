// Click a part of the 3D model to select the block that made it, and select a block to light up
// the part it made.
//
// While Render builds the code, every shape-making block is wrapped in bs_tag(n=K), where K
// indexes a list of block ids for this render (Blockscad.renderTables.blocks). The worker stamps K on each face that
// shape produced (js/extra-modules.js), so after a difference the walls of a hole belong to the
// cylinder that cut it. The Code tab and the OpenSCAD export never see bs_tag.

(function () {
  // Blocks whose output is new faces. Transforms and set operations only move or combine faces
  // that already carry a tag, so they are left out.
  var SHAPE_BLOCKS = [
    'sphere', 'cube', 'cylinder', 'torus', 'twistytorus', 'simple_cylinder',
    'circle', 'square', 'polygon', 'triangle_sss', 'triangle_ssa', 'triangle_asa',
    'triangle_sss_3d', 'triangle_ssa_3d', 'triangle_asa_3d',
    'bs_text', 'bs_3dtext', 'stl_import', 'z_equals_plotter',
    'linearextrude', 'rotateextrude', 'rotateextrudetwist', 'hull',
    'bs_regular_polygon', 'bs_star', 'bs_offset', 'bs_round_edges', 'bs_shell', 'bs_projection',
    'bs_polygon_points', 'bs_picture'
  ];
  var HIGHLIGHT = new THREE.Color(1, 0.62, 0.1);
  var DIM = 0.5;

  var Pick = {};
  window.BlockPick = Pick;

  function table() {
    return Blockscad.shownTables.blocks;
  }

  SHAPE_BLOCKS.forEach(function (type) {
    var gen = Blockly.OpenSCAD[type];
    if (!gen) return;
    Blockly.OpenSCAD[type] = function (block) {
      var code = gen.apply(this, arguments);
      if (!Blockscad.renderingNow || typeof code !== 'string' || !code.trim()) return code;
      return 'bs_tag(n=' + (Blockscad.renderTables.blocks.push(block.id) - 1) + '){\n' + code + '\n}';
    };
  });

  function viewer() {
    return Blockscad.gProcessor && Blockscad.gProcessor.viewer;
  }

  // Face i of the viewer's geometry -> the polygon it came from. csgToGeometry fans each polygon
  // into (vertices - 2) faces, in polygon order, so a running count gives the mapping.
  var faceMap = null;
  function facesOf(mesh) {
    if (faceMap && faceMap.mesh === mesh) return faceMap;
    var obj = Blockscad.gProcessor.currentObject;
    if (!(obj instanceof CSG) || !mesh || !mesh.geometry || !mesh.geometry.faces) return null;
    var polys = obj.canonicalized().polygons;
    var tags = [];
    for (var p = 0; p < polys.length; p++) {
      var tag = polys[p].shared && polys[p].shared.blockTag;
      for (var k = 2; k < polys[p].vertices.length; k++) tags.push(tag === undefined ? -1 : tag);
    }
    if (tags.length !== mesh.geometry.faces.length) return null;
    faceMap = { mesh: mesh, tags: tags, base: mesh.geometry.faces.map(function (f) { return f.color.clone(); }) };
    return faceMap;
  }

  function blockForTag(tag) {
    var id = table()[tag];
    var block = id && Blockscad.workspace.getBlockById(id);
    if (!block) return null;
    // A block hidden inside a collapsed block can't be shown, so select the collapsed one.
    var collapsed = block.collapsedParents && block.collapsedParents();
    return collapsed && collapsed.length ? collapsed[collapsed.length - 1] : block;
  }

  function scrollIntoView(block) {
    var ws = Blockscad.workspace;
    if (!ws.scrollbar) return;
    var m = ws.getMetrics();
    var xy = block.getRelativeToSurfaceXY();
    var hw = block.getHeightWidth();
    var left = xy.x * ws.scale - m.viewLeft;
    var top = xy.y * ws.scale - m.viewTop;
    var w = hw.width * ws.scale, h = Math.min(hw.height * ws.scale, m.viewHeight);
    if (left >= 0 && top >= 0 && left + w <= m.viewWidth && top + h <= m.viewHeight) return;
    var cx = (xy.x + hw.width / 2) * ws.scale;
    var cy = xy.y * ws.scale + h / 2;
    ws.scrollbar.set(cx - m.contentLeft - m.viewWidth / 2, cy - m.contentTop - m.viewHeight / 2);
  }

  function tagsUnder(block) {
    var ids = {};
    block.getDescendants().forEach(function (b) { ids[b.id] = 1; });
    var tags = {};
    table().forEach(function (id, i) { if (ids[id]) tags[i] = 1; });
    return tags;
  }

  // ---- 2D models ----
  // The viewer shows a flat shape as a sheet 0.1 mm thick whose faces run across several blocks,
  // so faces can't be tagged. The render sends the outline each block made instead.

  function flatParts() {
    var obj = Blockscad.gProcessor.currentObject;
    return obj instanceof CAG && obj.blockParts && obj.blockParts.length ? obj.blockParts : null;
  }

  function insideOutlines(x, y, outlines) {
    var inside = false;
    outlines.forEach(function (o) {
      for (var i = 0, j = o.length - 1; i < o.length; j = i++) {
        if ((o[i][1] > y) !== (o[j][1] > y) && x < (o[j][0] - o[i][0]) * (y - o[i][1]) / (o[j][1] - o[i][1]) + o[i][0]) inside = !inside;
      }
    });
    return inside;
  }

  function distanceToOutlines(x, y, outlines) {
    var best = Infinity;
    outlines.forEach(function (o) {
      for (var i = 0, j = o.length - 1; i < o.length; j = i++) {
        var dx = o[i][0] - o[j][0], dy = o[i][1] - o[j][1];
        var t = Math.max(0, Math.min(1, ((x - o[j][0]) * dx + (y - o[j][1]) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(o[j][0] + t * dx - x, o[j][1] + t * dy - y));
      }
    });
    return best;
  }

  // The part under a point. Where two overlap, the later one wins, the way paint does. The edge
  // of a hole belongs to whatever cut it.
  function tagOnFlat(point) {
    var parts = flatParts(), tag = -1, nearest = 0.05;
    parts.forEach(function (p) {
      if (!p.cut && insideOutlines(point.x, point.y, p.outlines)) tag = p.n;
    });
    if (tag >= 0 && Math.abs(point.z - 0.05) > 0.049) return tag;
    parts.forEach(function (p) {
      var d = distanceToOutlines(point.x, point.y, p.outlines);
      if (d < nearest) { nearest = d; tag = p.n; }
    });
    return tag;
  }

  function tagOfHole(point) {
    var tag = -1;
    flatParts().forEach(function (p) { if (p.cut && insideOutlines(point.x, point.y, p.outlines)) tag = p.n; });
    return tag;
  }

  function flatOverlay(tags) {
    var g = new THREE.Geometry();
    flatParts().forEach(function (p) {
      if (!tags[p.n]) return;
      var shapes = [];
      // Outlines may come in any order, holes included. An outline inside an odd number of the
      // others is a hole in the smallest one around it.
      var info = p.outlines.map(function (o) {
        var area = 0;
        o.forEach(function (a, i) { var b = o[(i + 1) % o.length]; area += a[0] * b[1] - b[0] * a[1]; });
        return { o: o, area: Math.abs(area), depth: 0 };
      }).sort(function (a, b) { return b.area - a.area; });
      info.forEach(function (a, i) {
        for (var k = 0; k < i; k++) if (insideOutlines(a.o[0][0], a.o[0][1], [info[k].o])) { a.depth++; a.around = info[k]; }
        var pts = a.o.map(function (q) { return new THREE.Vector2(q[0], q[1]); });
        if (a.depth % 2) a.around.shape.holes.push(new THREE.Path(pts));
        else shapes.push(a.shape = new THREE.Shape(pts));
        if (a.depth % 2) a.shape = a.around.shape;
      });
      shapes.forEach(function (shape) {
        [0.12, -0.02].forEach(function (z) {
          var sheet = new THREE.ShapeGeometry(shape);
          sheet.translate(0, 0, z);
          g.merge(sheet);
        });
      });
    });
    return g;
  }

  // Face colors go through the lights, so a lit part on a wall facing away (the inside of a
  // hole) came out dark brown. An unlit see-through layer over the same faces shows at any angle.
  function clearOverlay(v) {
    var o = v._pickOverlay;
    if (!o) return;
    if (o.parent) o.parent.remove(o);
    o.material.dispose();
    v._pickOverlay = null;
  }

  function addOverlay(v, g) {
    var o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: HIGHLIGHT, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }));
    o.position.copy(v.mesh.position);
    o.quaternion.copy(v.mesh.quaternion);
    o.scale.copy(v.mesh.scale);
    v.mesh.parent.add(o);
    v._pickOverlay = o;
  }

  function paint(selected) {
    var v = viewer();
    if (!v) return;
    clearOverlay(v);
    if (!v.mesh) return;
    var tags = selected ? tagsUnder(selected) : null;
    if (flatParts()) {
      if (tags && flatParts().some(function (p) { return tags[p.n]; })) addOverlay(v, flatOverlay(tags));
      if (v.onDraw) v.onDraw();
      return;
    }
    var map = facesOf(v.mesh);
    if (!map) return;
    var faces = v.mesh.geometry.faces;
    var lit = [];
    if (tags) for (var k = 0; k < faces.length; k++) if (tags[map.tags[k]]) lit.push(faces[k].clone());
    for (var i = 0; i < faces.length; i++) {
      var c = faces[i].color.copy(map.base[i]);
      if (!lit.length) continue;
      if (tags[map.tags[i]]) c.lerp(HIGHLIGHT, 0.85);
      else c.multiplyScalar(DIM);
    }
    v.mesh.geometry.colorsNeedUpdate = true;
    if (lit.length) {
      var g = new THREE.Geometry();
      g.vertices = v.mesh.geometry.vertices;
      g.faces = lit;
      addOverlay(v, g);
    }
    if (v.onDraw) v.onDraw();
  }

  function selectedBlock() {
    return Blockly.selected && Blockly.selected.workspace === Blockscad.workspace ? Blockly.selected : null;
  }

  function pickAt(clientX, clientY) {
    var v = viewer();
    if (!v || !v.mesh || !v.camera) return;
    var flat = flatParts();
    var map = flat ? null : facesOf(v.mesh);
    if (!flat && !map) return;
    var rect = v.renderer.domElement.getBoundingClientRect();
    var ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    // The orbit controls ease the camera between frames, so use where it is now, not where the
    // last frame drew it.
    v.camera.updateMatrixWorld();
    v.mesh.updateMatrixWorld(true);
    var ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, v.camera);
    var hit = ray.intersectObject(v.mesh, false)[0];
    if (!hit && flat) {
      // Through a hole. In a flat shape that is the only place to click on what cut it.
      var up = v.mesh.localToWorld(new THREE.Vector3(0, 0, 1)).sub(v.mesh.localToWorld(new THREE.Vector3(0, 0, 0)));
      var at = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(up.normalize(), v.mesh.localToWorld(new THREE.Vector3(0, 0, 0.05))));
      var cutter = at && blockForTag(tagOfHole(v.mesh.worldToLocal(at.clone())));
      if (cutter) return Pick.show(cutter);
    }
    if (!hit) {
      if (selectedBlock()) Blockly.selected.unselect();
      paint(null);
      return;
    }
    var block = blockForTag(flat ? tagOnFlat(v.mesh.worldToLocal(hit.point.clone())) : map.tags[hit.faceIndex]);
    if (!block) return;
    Pick.show(block);
  }

  // A click is a press and release that barely moved. Anything longer is the camera being turned.
  function watchClicks() {
    var v = viewer();
    var canvas = v && v.renderer && v.renderer.domElement;
    if (!canvas || canvas._blockPick) return !!canvas;
    canvas._blockPick = true;
    var down = null;
    canvas.addEventListener('pointerdown', function (e) {
      down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    });
    canvas.addEventListener('pointerup', function (e) {
      if (!down) return;
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      var quick = Date.now() - down.t < 500;
      down = null;
      if (moved < 6 && quick) pickAt(e.clientX, e.clientY);
    });
    canvas.title = 'Click a part to find its block. Shift + drag moves the view.';
    return true;
  }

  Pick.at = pickAt;
  Pick.blockForTag = blockForTag;
  Pick.show = function (block) {
    block.select();
    scrollIntoView(block);
    paint(block);
  };

  window.addEventListener('load', function () {
    document.body.addEventListener('renderDone', function () {
      faceMap = null;
      // The mesh is new after every render, so repaint the selected block's part on it.
      setTimeout(function () { paint(selectedBlock()); }, 150);
    });
    var tries = 0;
    var timer = setInterval(function () {
      if (watchClicks() || ++tries > 60) clearInterval(timer);
    }, 500);
    var hooked = setInterval(function () {
      if (!Blockscad.workspace) return;
      clearInterval(hooked);
      Blockscad.workspace.addChangeListener(function (e) {
        if (e.type === Blockly.Events.UI && e.element === 'selected') paint(selectedBlock());
      });
    }, 300);
  });
})();
