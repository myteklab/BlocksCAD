// Slider and text box: variables a person can change without touching the blocks. Each one gets a
// control over the 3D view, and becomes a Customizer line in the OpenSCAD file.

(function () {
  var OS = Blockly.OpenSCAD;
  var X = Blockscad.ExtraBlocks;

  function numberText(text) {
    var n = parseFloat(String(text).replace(/,/g, ''));
    if (!isFinite(n)) return null;
    return /^-?\d+\.\d{1,4}$/.test(String(text)) ? String(text) : String(n);
  }

  var named = {
    getVars: function () { return [this.getFieldValue('VAR')]; },
    renameVar: function (from, to) {
      if (Blockly.Names.equals(from, this.getFieldValue('VAR'))) this.setFieldValue(to, 'VAR');
    },
    customContextMenu: Blockly.Blocks.controls_for.customContextMenu
  };
  function block(def) {
    Object.keys(named).forEach(function (k) { def[k] = named[k]; });
    return def;
  }

  Blockly.Blocks.bs_slider = block({
    init: function () {
      this.setColour(Blockscad.Toolbox.HEX_VARIABLE);
      this.appendDummyInput()
        .appendField('slider').appendField(new Blockly.FieldVariable('size'), 'VAR')
        .appendField('from').appendField(new Blockly.FieldTextInput('5', numberText), 'MIN')
        .appendField('to').appendField(new Blockly.FieldTextInput('50', numberText), 'MAX')
        .appendField('now').appendField(new Blockly.FieldTextInput('20', numberText), 'START');
      this.setTooltip('A number you can change by dragging, on the 3D view. Put its variable into any block. Whole numbers move by 1; type a decimal to move by less.');
    }
  });
  Blockly.Blocks.bs_textbox = block({
    init: function () {
      this.setColour(Blockscad.Toolbox.HEX_VARIABLE);
      this.appendDummyInput()
        .appendField('text box').appendField(new Blockly.FieldVariable('name'), 'VAR')
        .appendField('now').appendField(new Blockly.FieldTextInput('Ada'), 'TEXT');
      this.setTooltip('Words you can change in a box on the 3D view. Put its variable into a text block.');
    }
  });
  // Their lines go at the top of the code, wherever the blocks are, because everything else may
  // use them and OpenSCAD's Customizer stops looking at the first shape.
  OS.bs_slider = function () { return ''; };
  OS.bs_textbox = function () { return ''; };

  function decimals(text) {
    return (String(text).split('.')[1] || '').length;
  }

  function read(b) {
    if (b.type === 'bs_textbox') return { text: b.getFieldValue('TEXT') };
    var a = Number(b.getFieldValue('MIN')), z = Number(b.getFieldValue('MAX')), v = Number(b.getFieldValue('START'));
    var min = Math.min(a, z), max = Math.max(a, z);
    // From the text, where 4.0 keeps its place. Going by the number, a slider at 3.5 turned into
    // one that moves by 1 as soon as it passed 4.
    var places = Math.min(4, Math.max.apply(null, ['MIN', 'MAX', 'START'].map(function (f) { return decimals(b.getFieldValue(f)); })));
    return { min: min, max: max, places: places, value: Math.max(min, Math.min(max, v)), step: Number(Math.pow(10, -places).toFixed(places)) };
  }

  function controls(ws) {
    return ws.getTopBlocks(true).filter(function (b) { return (b.type === 'bs_slider' || b.type === 'bs_textbox') && !b.disabled; });
  }

  X.topLines.push(function (ws) {
    return controls(ws).map(function (b) {
      var name = OS.variableDB_.getName(b.getFieldValue('VAR'), Blockly.Variables.NAME_TYPE);
      var r = read(b);
      if (r.text !== undefined) return name + '=' + OS.quote_(r.text) + ';\n';
      return name + '=' + r.value + '; // [' + r.min + ':' + (r.step === 1 ? '' : r.step + ':') + r.max + ']\n';
    }).join('');
  });

  // ---- toolbox: first in the Variables tab ----

  var flyoutCategory = Blockly.Variables.flyoutCategory;
  Blockly.Variables.flyoutCategory = function () {
    var made = Blockly.Xml.textToDom('<xml><block type="bs_slider"></block><block type="bs_textbox"></block></xml>');
    return [].slice.call(made.children || made.childNodes).concat(flyoutCategory.apply(this, arguments));
  };

  // ---- the panel ----

  var panel = null, showing = '';
  var holding = null;

  function change(b, field, value) {
    // One undo step for a whole drag.
    Blockly.Events.setGroup(holding || true);
    if (!holding) holding = Blockly.Events.getGroup();
    b.setFieldValue(value, field);
    Blockly.Events.setGroup(false);
  }

  function addControl(b) {
    var r = read(b);
    var label = document.createElement('label');
    var name = document.createElement('span');
    name.textContent = b.getFieldValue('VAR');
    label.appendChild(name);
    var input = document.createElement('input');
    input.setAttribute('data-block', b.id);
    if (r.text !== undefined) {
      input.type = 'text';
      input.maxLength = 60;
      input.value = r.text;
      input.addEventListener('input', function () { change(b, 'TEXT', input.value); });
      input.addEventListener('change', function () {
        holding = null;
        Blockscad.AutoRender.onceAnyway();
      });
    } else {
      var value = document.createElement('span');
      value.className = 'bs-value';
      value.textContent = r.value;
      label.appendChild(value);
      input.type = 'range';
      input.min = r.min;
      input.max = r.max;
      input.step = r.step;
      input.value = r.value;
      input.addEventListener('input', function () {
        Blockscad.AutoRender.live(true);
        value.textContent = input.value;
        change(b, 'START', Number(input.value).toFixed(r.places));
      });
      input.addEventListener('change', function () {
        holding = null;
        // Blockly sends its change events a moment later, and they still belong to the drag.
        setTimeout(function () {
          Blockscad.AutoRender.live(false);
          if (Blockscad.AutoRender.active()) Blockscad.AutoRender.soon(0);
          else Blockscad.AutoRender.onceAnyway();
        }, 30);
      });
    }
    label.appendChild(input);
    panel.appendChild(label);
  }

  function refresh() {
    var v = Blockscad.gProcessor && Blockscad.gProcessor.viewer;
    var holder = v && v.renderer && v.renderer.domElement.parentElement;
    if (!holder) return;
    var list = controls(Blockscad.workspace);
    if (!panel) {
      if (!list.length) return;
      panel = document.createElement('div');
      panel.id = 'bs-sliders';
      // Blockly listens for Delete and Ctrl+Z on the whole page. Typing keeps them to itself; a
      // slider has no use for them, and undo right after a drag has to work.
      panel.addEventListener('keydown', function (e) {
        if (e.target.type === 'text') e.stopPropagation();
      });
      // Blockly cancels the press, so the browser never takes the focus out of the box.
      document.getElementById('blocklyDiv').addEventListener('pointerdown', function () {
        if (panel.contains(document.activeElement)) document.activeElement.blur();
      }, true);
      holder.appendChild(panel);
    }
    panel.style.display = list.length ? '' : 'none';
    var shape = JSON.stringify(list.map(function (b) {
      var r = read(b);
      return [b.id, b.getFieldValue('VAR'), r.min, r.max, r.step];
    }));
    if (shape !== showing) {
      showing = shape;
      panel.textContent = '';
      list.forEach(addControl);
      return;
    }
    // Same controls: only a value was typed on a block, or undone.
    list.forEach(function (b, i) {
      var label = panel.children[i], input = label.querySelector('input'), r = read(b);
      if (input === document.activeElement && holding) return;
      input.value = r.text !== undefined ? r.text : r.value;
      var value = label.querySelector('.bs-value');
      if (value) value.textContent = r.value;
    });
  }

  window.addEventListener('load', function () {
    // The gallery preview loads this file for the blocks alone.
    if (!Blockscad.AutoRender) return;
    var waiting = setInterval(function () {
      if (!Blockscad.workspace || !Blockscad.gProcessor || !Blockscad.gProcessor.viewer) return;
      clearInterval(waiting);
      Blockscad.workspace.addChangeListener(function (e) {
        if (e.type !== Blockly.Events.UI) refresh();
      });
      refresh();
      // A project loads with events off, so nothing announces its sliders but the render.
      document.body.addEventListener('renderDone', refresh);
    }, 100);
  });
})();
