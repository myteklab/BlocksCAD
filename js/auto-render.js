// Auto: draws the model again shortly after a block changes, and shows how long a render took.
// Loaded after pick.js. Not used by preview.html.
//
// On by default while renders are quick. A slow model turns it off by itself, since on a
// Chromebook a render every few seconds would make dragging blocks a fight.

(function () {
  var SLOW = 1500;
  // A new worker's first draw also reads the fonts and runs code the browser has not warmed up:
  // 6.5 s for a model that then took 1.1 s. It only counts when no start-up could explain it.
  var SLOW_COLD = 10000;
  var WAIT = 600;
  var OFF_KEY = 'blockscad_auto_render_off';

  // 'on' is only ever a choice for this visit: made on a quick project, it should not follow the
  // student into a slow one.
  var choice = null;
  try { if (localStorage.getItem(OFF_KEY) === '1') choice = 'off'; } catch (e) {}

  var lastMs = null;
  var countedMs = null;   // the last time that says something about the model
  var shownCode = null;
  var timer = null;
  var live = false;       // a slider is being dragged
  var changedMidway = false;
  var box = null, said = null, note = null;

  function proc() { return Blockscad.gProcessor; }

  function active() {
    if (choice) return choice === 'on';
    return !(countedMs > SLOW);
  }

  function showState() {
    if (!box) return;
    box.checked = active();
    var label = box.parentNode;
    label.title = active() ? 'Draws the model again after each change.'
      : (choice === 'off' ? 'Check this to draw the model again after each change.'
        : 'Off because this model takes ' + seconds(countedMs) + ' to draw. Check it to keep it on anyway.');
  }

  function seconds(ms) {
    if (ms < 100) return 'under 0.1 s';
    return (ms < 9950 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)) + ' s';
  }

  function say(text) {
    if (said) said.textContent = text;
  }

  // Too long to sit beside Render, so it goes over the model with the other messages.
  function wait(text) {
    if (!note) {
      var dock = text && Blockscad.viewDock();
      if (!dock) return;
      note = document.createElement('div');
      note.id = 'bs-note';
      note.setAttribute('role', 'status');
      dock.appendChild(note);
    }
    note.textContent = text;
  }

  // A text box is empty for a moment every time a name is retyped.
  function blankTextBox() {
    var blocks = Blockscad.workspace.getAllBlocks();
    return blocks.some(function (b) {
      if (b.type !== 'bs_textbox' || b.disabled || b.getFieldValue('TEXT').trim()) return false;
      return blocks.some(function (u) {
        return u.type === 'variables_get' && Blockly.Names.equals(u.getFieldValue('VAR'), b.getFieldValue('VAR'));
      });
    });
  }

  // ---- keeping the last model on screen until the next one is ready ----
  // Upstream empties the viewer when a render starts. For a render nobody pressed a button for,
  // that made the model blink with every number typed.

  var P = Blockscad.Processor.prototype;
  var clearViewer = P.clearViewer;
  var setCurrentObject = P.setCurrentObject;
  var setError = P.setError;
  var enableItems = P.enableItems;

  P.clearViewer = function () {
    if (Blockscad.autoRendering && this.viewer && this.viewer.mesh) {
      this.keptModel = true;
      return;
    }
    this.keptModel = false;
    clearViewer.apply(this, arguments);
  };
  P.setCurrentObject = function () {
    if (this.keptModel) {
      this.keptModel = false;
      clearViewer.call(this);
    }
    return setCurrentObject.apply(this, arguments);
  };
  P.setError = function (text) {
    if (text && this.keptModel) {
      this.keptModel = false;
      clearViewer.call(this);
    }
    return setError.apply(this, arguments);
  };
  // The Render button turns into Cancel while a render runs. For a quick automatic one that was
  // only a flicker, so it waits to see whether this render is a long one.
  P.enableItems = function () {
    var self = this;
    if (!Blockscad.autoRendering || !this.processing) return enableItems.apply(this, arguments);
    clearTimeout(this.cancelTimer);
    this.cancelTimer = setTimeout(function () { if (self.processing) enableItems.call(self); }, 400);
  };

  // Upstream also makes a strip of 13 pictures and an STL after every render. The strip is only
  // for a button, and the STL is made again when it is exported.
  var takeRotatingPic = Blockscad.Viewer.prototype.takeRotatingPic;
  Blockscad.Viewer.prototype.takeRotatingPic = function () {
    return Blockscad.autoRendering ? 'null' : takeRotatingPic.apply(this, arguments);
  };
  var takeRPic = Blockscad.takeRPic;
  Blockscad.takeRPic = function () {
    var p = proc();
    if (p && p.imgStrip === 'null' && p.hasSolid()) p.imgStrip = p.rpicviewer.takeRotatingPic(1, Blockscad.numRotPics);
    return takeRPic.apply(this, arguments);
  };
  var generateBinaryStl = P.generateBinaryStl;
  P.generateBinaryStl = function () {
    if (!Blockscad.autoRendering) generateBinaryStl.apply(this, arguments);
  };

  // ---- deciding whether there is something to draw ----

  function resolution() {
    return $('input[name="resolution"]:checked').val();
  }

  // The code a render would run, or the reason not to run one. The Render button points at empty
  // spots and complains, which is right when it was pressed and wrong halfway through a drag.
  function look() {
    var mix = Blockscad.mixes2and3D();
    if (!mix[1]) return { empty: true };
    if (mix[0]) return { wait: '2D and 3D shapes can\'t be drawn together' };
    Blockscad.missingFields = [];
    Blockscad.illegalValue = [];
    Blockscad.invalidTriangleSide = [];
    Blockscad.invalidTriangleAngle = [];
    if (blankTextBox()) return { wait: 'Waiting: a text box is empty' };
    var code = Blockscad.codeForRender();
    var missing = Blockscad.missingFields.length;
    var bad = Blockscad.illegalValue.length + Blockscad.invalidTriangleSide.length + Blockscad.invalidTriangleAngle.length;
    Blockscad.missingFields = [];
    Blockscad.illegalValue = [];
    Blockscad.invalidTriangleSide = [];
    Blockscad.invalidTriangleAngle = [];
    if (missing) return { wait: 'Waiting: a block has an empty spot' };
    if (bad) return { wait: 'Waiting: a number can\'t be used there' };
    return { code: code + '\n' + resolution() };
  }

  // A stopped render drew nothing, so its code must not count as shown. Letting go of a slider
  // mid-render used to leave the model on the value before.
  function stop() {
    proc().abort();
    shownCode = null;
  }

  function draw() {
    timer = null;
    if (!active() || !proc()) return;
    if (Blockly.dragMode_ !== Blockly.DRAG_NONE && !live) return soon(200);
    if (proc().processing) {
      if (live) { changedMidway = true; return; }
      stop();
    }
    var now = look();
    wait(now.wait || '');
    if (now.empty) {
      shownCode = null;
      if (proc().hasSolid()) clearViewer.call(proc());
      return say('');
    }
    if (now.wait) return say('');
    if (now.code === shownCode && proc().hasSolid()) return say(lastMs === null ? '' : seconds(lastMs));
    Blockscad.autoRendering = true;
    render.call(Blockscad);
    shownCode = now.code;
  }

  function soon(ms) {
    clearTimeout(timer);
    timer = setTimeout(draw, ms === undefined ? WAIT : ms);
  }

  var render = Blockscad.doRender;
  Blockscad.doRender = function () {
    clearTimeout(timer);
    wait('');
    Blockscad.autoRendering = false;
    shownCode = null;
    try { shownCode = look().code || null; } catch (e) {}
    return render.apply(this, arguments);
  };

  function onChange(e) {
    if (e.type === Blockly.Events.UI || !active()) return;
    // A slider moves many times a second. Stopping each render for the next would never finish
    // one, so while it is held each render runs out and the next starts from wherever it is then.
    if (live) {
      if (proc().processing) changedMidway = true;
      else if (!timer) soon(20);
      return;
    }
    if (proc().processing && Blockscad.autoRendering) stop();
    soon();
  }

  function onDone() {
    var p = proc();
    var stats = Blockscad.lastRenderStats;
    if (p.hasError || !stats || !p.hasSolid()) say('');
    else {
      lastMs = stats.total + (Date.now() - stats.arrived);
      if (!stats.cold || lastMs > SLOW_COLD) countedMs = lastMs;
      say(seconds(lastMs));
      showState();
    }
    Blockscad.autoRendering = false;
    if (changedMidway) {
      changedMidway = false;
      soon(0);
    }
  }

  Blockscad.AutoRender = {
    active: active,
    soon: soon,
    live: function (on) { live = on; },
    // For a slider let go on a slow model: one render, unless the student turned Auto off.
    onceAnyway: function () { if (!active() && choice !== 'off') Blockscad.doRender(); }
  };

  window.addEventListener('load', function () {
    var waiting = setInterval(function () {
      var button = document.getElementById('abortButton');
      if (!button || !Blockscad.workspace || !proc()) return;
      clearInterval(waiting);
      var label = document.createElement('label');
      label.id = 'bs-auto';
      box = document.createElement('input');
      box.type = 'checkbox';
      label.appendChild(box);
      label.appendChild(document.createTextNode(' Auto'));
      said = document.createElement('span');
      said.id = 'bs-render-time';
      said.setAttribute('aria-live', 'polite');
      var holder = document.createElement('div');
      holder.id = 'bs-auto-box';
      holder.appendChild(label);
      holder.appendChild(said);
      button.parentNode.insertBefore(holder, button.nextSibling);
      box.addEventListener('change', function () {
        choice = box.checked ? 'on' : 'off';
        wait('');
        try { localStorage.setItem(OFF_KEY, box.checked ? '0' : '1'); } catch (e) {}
        showState();
        if (box.checked) soon(0);
      });
      showState();
      Blockscad.workspace.addChangeListener(onChange);
      document.body.addEventListener('renderDone', onDone);
      $('input[name="resolution"]').on('change', function () { if (active()) soon(0); });
    }, 100);
  });
})();
