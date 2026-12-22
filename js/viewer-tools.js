// The row of buttons on the 3D view (Front, Top, Side, Angle, Fit, Print Check, Save a picture)
// and Big blocks.
//
// Blockscad.setHost({...}) is how the page around BlocksCAD takes part, if there is one. It may
// give:
//   studentKey          a string that is different for each student who uses this browser
//   pickSvg(cb)         let the student choose an SVG they own; cb({ name, text }) or cb({ error })
//   sendToPrinter(stl, name)    a Blob
//   openInOpenSCAD(code, name)
//   savePicture(png, name)      a Blob
//   savesToFiles        true if saveAs puts files in the page's own storage and not in a download
// Anything not set falls back to plain browser behavior, or its button stays hidden.

(function () {
  Blockscad.host = {};
  Blockscad.setHost = function (host) {
    Object.keys(host).forEach(function (k) { Blockscad.host[k] = host[k]; });
    if (document.getElementById('bs-big-blocks')) Blockscad.setBigBlocks(wantsBig(), false);
    if (Blockscad.host.savesToFiles) {
      // In Msg as well as on the page: upstream fills the menu a second time as it starts.
      Blockscad.Msg.SAVE_SCAD_LOCAL = Blockscad.Msg.SAVE_SCAD_LOCAL.replace('to your Computer', 'to My Files');
      $('#saveOpenscad').text(Blockscad.Msg.SAVE_SCAD_LOCAL);
    }
    window.dispatchEvent(new Event('bs-host'));
  };

  // Picking a new default color, or opening a project, threw an error while a 2D shape was on
  // screen: upstream redraws the shape without giving it its 0.1 mm of thickness first.
  var setCsg = Blockscad.Viewer.prototype.setCsg;
  Blockscad.Viewer.prototype.setCsg = function (shape, big) {
    return setCsg.call(this, Blockscad.Processor.convertToSolid(shape), big);
  };

  // A blocks file is for "Load Blocks from your Computer", so it is always a real download, also
  // where the page around BlocksCAD has replaced saveAs with its own storage.
  var download = window.saveAs;
  Blockscad.saveBlocksLocal = function () {
    var xml = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(Blockscad.workspace));
    download(new Blob([xml], { type: 'text/plain;charset=utf-8' }), ($('#project-name').val() || 'BlocksCAD') + '.xml');
    Blockscad.setSaveNeeded(false);
  };

  // GLB is added to the file types in index.html, and upstream's lookup had never heard of it.
  var formatInfo = Blockscad.Processor.prototype.formatInfo;
  Blockscad.Processor.prototype.formatInfo = function (format) {
    if (format === 'glb') return { displayName: 'GLB (3D Model)', extension: 'glb', mimetype: 'model/gltf-binary' };
    return formatInfo.apply(this, arguments);
  };

  // Upstream says "1 blocks are missing fields".
  Blockscad.Msg.PARSING_ERROR_MISSING_FIELDS = 'Blocks with an empty spot: %1';

  // Blockly takes Ctrl+Z from anywhere but a text field and leaves the browser's own undo to run
  // too. That one goes back to the last field typed in, so undoing a slider also changed the
  // words in the search box.
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (!(e.ctrlKey || e.metaKey) || !/^[zy]$/i.test(e.key || '')) return;
    if (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(t.type))) return;
    e.preventDefault();
  }, true);

  function viewer() {
    return Blockscad.gProcessor && Blockscad.gProcessor.viewer;
  }

  // Everything along the bottom of the 3D view, stacked, so that a message or Print Check sits
  // above the buttons even where they need two rows.
  Blockscad.viewDock = function () {
    var dock = document.getElementById('bs-dock');
    var v = viewer();
    var holder = v && v.renderer && v.renderer.domElement.parentElement;
    if (dock || !holder) return dock;
    dock = document.createElement('div');
    dock.id = 'bs-dock';
    holder.appendChild(dock);
    // Beside Render there was only room for the first few words of an error.
    var error = document.getElementById('error-message');
    if (error) dock.appendChild(error);
    return dock;
  };

  // ---- view buttons ----

  var VIEWS = [
    ['Front', 'front', 'See it from the front'],
    ['Top', 'top', 'See it from above'],
    ['Side', 'right', 'See it from the right side'],
    ['Angle', 'diagonal', 'See it from a corner'],
    ['Fit', null, 'Bring the whole model back into view']
  ];

  function button(text, title, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'bs-btn';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  function addViewButtons() {
    var v = viewer();
    var dock = Blockscad.viewDock();
    // fixViewer in index.html swaps the camera controls in first; the buttons drive those.
    if (!dock || !v.controls || !v.controls.targetSpherical) return false;
    var row = document.createElement('div');
    row.id = 'bs-views';
    VIEWS.forEach(function (view) {
      row.appendChild(button(view[0], view[2], function () {
        if (view[1]) {
          v.viewReset(view[1]);
          var menu = document.getElementById('viewMenu');
          if (menu) menu.value = view[1];
        }
        window.zoomToFit(v);
      }));
    });
    row.appendChild(button('Save a picture', 'Save what you see as a PNG', Blockscad.savePicture));
    dock.appendChild(row);
    Blockscad.viewButtons = row;
    window.dispatchEvent(new Event('bs-view-buttons'));
    return true;
  }

  // ---- save a picture ----
  // Upstream's camera button saves a JPG of the bare model with the toolbar's file name rules.
  // This is what is on screen, as a PNG.

  Blockscad.savePicture = function () {
    var v = viewer();
    if (!v || !v.mesh) return Blockscad.tell('Draw a model first, then save a picture of it.');
    // The drawing is only readable in the same turn it was made.
    v.renderer.render(v.scene, v.camera);
    v.renderer.domElement.toBlob(function (blob) {
      if (!blob) return Blockscad.tell('The picture could not be made. Try again.');
      (Blockscad.host.savePicture || saveAs)(blob, 'BlocksCAD_picture.png');
    }, 'image/png');
  };

  // A short message over the viewer that goes away by itself.
  var telling = null;
  Blockscad.tell = function (text) {
    var div = document.getElementById('bs-tell');
    if (!div) {
      div = document.createElement('div');
      div.id = 'bs-tell';
      div.setAttribute('role', 'status');
      (Blockscad.viewDock() || document.body).appendChild(div);
    }
    div.textContent = text;
    div.classList.add('on');
    clearTimeout(telling);
    telling = setTimeout(function () { div.classList.remove('on'); }, 5000);
  };

  // ---- big blocks ----

  var BIG = 1.25;

  function bigKey() {
    return 'blockscad_big_blocks' + (Blockscad.host.studentKey ? ':' + Blockscad.host.studentKey : '');
  }
  function wantsBig() {
    try { return localStorage.getItem(bigKey()) === '1'; } catch (e) { return false; }
  }

  // The flyout draws at the workspace's own scale, so it grows with it. The toolbox is CSS.
  Blockscad.setBigBlocks = function (on, keep) {
    document.body.classList.toggle('bs-big', on);
    var ws = Blockscad.workspace;
    ws.options.zoomOptions.startScale = on ? BIG : 1;
    ws.setScale(on ? BIG : 1);
    if (ws.toolbox_) ws.toolbox_.position();
    Blockly.svgResize(ws);
    var link = document.getElementById('bs-big-blocks');
    if (link) {
      link.setAttribute('aria-pressed', on ? 'true' : 'false');
      link.textContent = on ? 'Big blocks: on' : 'Big blocks: off';
    }
    if (keep) try { localStorage.setItem(bigKey(), on ? '1' : '0'); } catch (e) {}
  };

  function addBigBlocks() {
    var bar = document.querySelector('#top-navigation-bar .navbar-nav');
    if (!bar) return;
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.href = '#';
    a.id = 'bs-big-blocks';
    a.setAttribute('role', 'button');
    a.title = 'Bigger blocks and bigger words in the toolbox';
    a.addEventListener('click', function (e) {
      e.preventDefault();
      Blockscad.setBigBlocks(!document.body.classList.contains('bs-big'), true);
    });
    li.appendChild(a);
    bar.appendChild(li);
    Blockscad.setBigBlocks(wantsBig(), false);
  }

  window.addEventListener('load', function () {
    var waitForBlocks = setInterval(function () {
      if (!Blockscad.workspace || !Blockscad.workspace.toolbox_) return;
      clearInterval(waitForBlocks);
      addBigBlocks();
    }, 100);
    var waitForView = setInterval(function () {
      if (addViewButtons()) clearInterval(waitForView);
    }, 200);
  });
})();
