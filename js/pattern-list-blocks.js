// Repeat, the Pattern tab, the Lists tab, and polygon from a list of points.
//
// Everything here writes plain OpenSCAD for loops and lists, which the upstream translator
// already runs, so the render and the exported file use the same code.

(function () {
  var OS = Blockly.OpenSCAD;
  var X = Blockscad.ExtraBlocks;
  var T = Blockscad.Toolbox;

  X.addCategoryColor('HEX_PATTERN', 'HEX_MODIFY', '#C2185B', '#b56576');
  X.addCategoryColor('HEX_LIST', 'HEX_LOOP', '#5D4037', '#8d6e63');

  function newName(base) {
    return OS.variableDB_.getDistinctName(base, Blockly.Variables.NAME_TYPE);
  }

  // ---- repeat N times, and for each item ----

  var loopVariable = {
    getVars: function () { return [this.getFieldValue('VAR')]; },
    renameVar: function (from, to) {
      if (Blockly.Names.equals(from, this.getFieldValue('VAR'))) this.setFieldValue(to, 'VAR');
    },
    customContextMenu: Blockly.Blocks.controls_for.customContextMenu,
    setType: X.flexibleType
  };
  function loopBlock(def) {
    Object.keys(loopVariable).forEach(function (k) { def[k] = loopVariable[k]; });
    return def;
  }
  function loopBody(block, head) {
    var body = OS.statementToCode(block, 'DO');
    var vars = OS.returnVarCode(block);
    return head + '{\n' + vars[0] + body + '\n' + vars[1] + '}';
  }

  Blockly.Blocks.controls_repeat = loopBlock({
    init: function () {
      this.category = 'LOOP';
      this.setColour(T.HEX_LOOP);
      this.appendValueInput('TIMES').setCheck('Number').appendField('repeat');
      this.appendDummyInput().appendField('times, counting with').appendField(new Blockly.FieldVariable(null), 'VAR');
      this.appendStatementInput('DO').setCheck(['CSG', 'CAG']);
      this.setInputsInline(true);
      this.setPreviousStatement(true, ['CSG', 'CAG']);
      this.setTooltip('Makes the shape this many times. The counting variable is 1 for the first copy, 2 for the second, and so on. Use it inside, or every copy lands in the same place.');
    }
  });
  OS.controls_repeat = function (block) {
    var name = OS.variableDB_.getName(block.getFieldValue('VAR'), Blockly.Variables.NAME_TYPE);
    return loopBody(block, 'for (' + name + '=[1:' + X.positive(block, 'TIMES', 1) + '])');
  };

  Blockly.Blocks.controls_forEach = loopBlock({
    init: function () {
      this.category = 'LOOP';
      this.setColour(T.HEX_LIST);
      this.appendValueInput('LIST').setCheck('Array').appendField('for each').appendField(new Blockly.FieldVariable('item'), 'VAR').appendField('in');
      this.appendStatementInput('DO').setCheck(['CSG', 'CAG']);
      this.setInputsInline(true);
      this.setPreviousStatement(true, ['CSG', 'CAG']);
      this.setTooltip('Makes the shape once for every item in a list. The variable holds the item.');
    }
  });
  OS.controls_forEach = function (block) {
    var name = OS.variableDB_.getName(block.getFieldValue('VAR'), Blockly.Variables.NAME_TYPE);
    return loopBody(block, 'for (' + name + '=' + X.num(block, 'LIST', '[]') + ')');
  };

  // ---- patterns ----

  function patternBlock(title, inputs, tooltip) {
    return X.wrapperBlock({
      init: function () {
        this.category = 'TRANSFORM';
        this.setColour(T.HEX_PATTERN);
        this.appendDummyInput().appendField(title);
        inputs.call(this);
        this.appendStatementInput('A').setCheck(['CSG', 'CAG']);
        this.setInputsInline(true);
        this.setPreviousStatement(true, ['CSG', 'CAG']);
        this.setTooltip(tooltip);
      },
      setType: X.flexibleType
    });
  }

  // "every" is start to start, the same as the numbers in translate: a loop cannot know how wide
  // the shape inside it is.
  Blockly.Blocks.bs_pattern_line = patternBlock('repeat in a line', function () {
    X.numberInput(this, 'COUNT', 'copies');
    X.numberInput(this, 'GAP', 'every');
    this.appendDummyInput().appendField('mm').appendField(new Blockly.FieldDropdown([['to the right', 'X'], ['to the back', 'Y'], ['up', 'Z']]), 'DIR');
  }, 'Makes copies in a row: fence posts, stairs, windows. "Every" is the distance from the start of one copy to the start of the next.');
  OS.bs_pattern_line = function (block) {
    var i = newName('copy');
    var step = i + '*' + X.num(block, 'GAP', 10);
    var dir = block.getFieldValue('DIR');
    // A flat shape has no up, so up the page is the back.
    if (dir === 'Z' && block.previousConnection.check_[0] === 'CAG' && block.previousConnection.check_.length === 1) dir = 'Y';
    var move = { X: [step, 0, 0], Y: [0, step, 0], Z: [0, 0, step] }[dir];
    return X.wrapStatement(block, 'for (' + i + '=[0:' + X.positive(block, 'COUNT', 1) + '-1]) translate([' + move.join(', ') + '])');
  };

  Blockly.Blocks.bs_pattern_circle = patternBlock('repeat in a circle', function () {
    X.numberInput(this, 'COUNT', 'copies');
    X.numberInput(this, 'RAD', 'radius');
    this.appendDummyInput().appendField(new Blockly.FieldDropdown([['turn to face out', 'true'], ['keep facing the same way', 'false']]), 'TURN');
  }, 'Makes copies around a circle: gear teeth, flower petals, spokes. The radius is from the middle to each copy.');
  OS.bs_pattern_circle = function (block) {
    var i = newName('copy');
    var count = X.positive(block, 'COUNT', 1);
    var r = X.num(block, 'RAD', 20);
    var angle = i + '*360/' + count;
    var move = block.getFieldValue('TURN') === 'true'
      ? 'rotate([0, 0, ' + angle + ']) translate([' + r + ', 0, 0])'
      : 'translate([' + r + '*cos(' + angle + '), ' + r + '*sin(' + angle + '), 0])';
    return X.wrapStatement(block, 'for (' + i + '=[0:' + count + '-1]) ' + move);
  };

  Blockly.Blocks.bs_pattern_grid = patternBlock('repeat in a grid', function () {
    X.numberInput(this, 'COLS', 'columns');
    X.numberInput(this, 'GAPX', 'every');
    X.numberInput(this, 'ROWS', 'rows');
    X.numberInput(this, 'GAPY', 'every');
  }, 'Makes copies in rows and columns: a tray of cups, a waffle, bricks. "Every" is the distance from the start of one copy to the start of the next.');
  OS.bs_pattern_grid = function (block) {
    var c = newName('column'), r = newName('row');
    var cols = X.positive(block, 'COLS', 1), rows = X.positive(block, 'ROWS', 1);
    return X.wrapStatement(block, 'for (' + c + '=[0:' + cols + '-1], ' + r + '=[0:' + rows + '-1]) translate([' +
      c + '*' + X.num(block, 'GAPX', 10) + ', ' + r + '*' + X.num(block, 'GAPY', 10) + ', 0])');
  };

  // ---- lists ----

  function listItem(block, i) {
    var input = block.appendValueInput('ADD' + i).setAlign(Blockly.ALIGN_RIGHT);
    if (i === 0) input.appendField('list of');
    return input;
  }

  // Upstream's list block grows through a pop-up workshop. This one grows with + and -, the way
  // every other block here does. The saved form is upstream's.
  Blockly.Blocks.lists_create_with = {
    init: function () {
      this.setColour(T.HEX_LIST);
      this.itemCount_ = 0;
      this.setItems_(3);
      this.setOutput(true, 'Array');
      this.setMutatorPlus(new Blockly.MutatorPlus(this));
      this.setMutatorMinus(new Blockly.MutatorMinus(this));
      this.setTooltip('A list of numbers, words or points, in order.');
    },
    setItems_: function (n) {
      while (this.itemCount_ < n) listItem(this, this.itemCount_++);
      while (this.itemCount_ > n && this.itemCount_ > 1) this.removeInput('ADD' + (--this.itemCount_));
    },
    mutationToDom: function () {
      var m = document.createElement('mutation');
      m.setAttribute('items', this.itemCount_);
      return m;
    },
    domToMutation: function (xml) {
      this.setItems_(parseInt(xml.getAttribute('items'), 10) || 1);
    },
    updateShape_: function (dir) {
      this.setItems_(Math.max(1, this.itemCount_ + dir));
    }
  };
  OS.lists_create_with = function (block) {
    var items = [];
    for (var i = 0; i < block.itemCount_; i++) items.push(X.num(block, 'ADD' + i, '0'));
    return ['[' + items.join(', ') + ']', OS.ORDER_ATOMIC];
  };

  Blockly.Blocks.lists_length = {
    init: function () {
      this.setColour(T.HEX_LIST);
      this.appendValueInput('VALUE').setCheck(['Array', 'String']).appendField('length of');
      this.setOutput(true, 'Number');
      this.setTooltip('How many items are in a list.');
    }
  };
  OS.lists_length = function (block) {
    return ['len(' + X.num(block, 'VALUE', '[]') + ')', OS.ORDER_FUNCTION_CALL];
  };

  Blockly.Blocks.lists_getIndex = {
    init: function () {
      this.setColour(T.HEX_LIST);
      this.appendValueInput('AT').setCheck('Number').appendField('item');
      this.appendValueInput('VALUE').setCheck('Array').appendField('of');
      this.setInputsInline(true);
      this.setOutput(true);
      this.setTooltip('One item from a list. The first item is number 1.');
    }
  };
  OS.lists_getIndex = function (block) {
    var at = X.num(block, 'AT', 1);
    // OpenSCAD counts from 0.
    var index = isNaN(at) ? at + '-1' : Number(at) - 1;
    if (index < 0) Blockscad.illegalValue.push(block.getInputTargetBlock('AT').id);
    return [X.num(block, 'VALUE', '[0]') + '[' + index + ']', OS.ORDER_ATOMIC];
  };

  // ---- points ----

  // Upstream counts a point as a 2D shape, so a list of points on its own looked like something
  // to render, and a 3D project holding one was refused as mixing 2D and 3D.
  var pointInit = Blockly.Blocks.point_2d.init;
  Blockly.Blocks.point_2d.init = function () {
    pointInit.call(this);
    this.category = null;
    this.setColour(T.HEX_LIST);
    this.setTooltip('A spot on the flat page. X goes right, Y goes up.');
  };

  Blockly.Blocks.bs_polygon_points = {
    init: function () {
      this.category = 'PRIMITIVE_CAG';
      this.setColour(T.HEX_2D_PRIMITIVE);
      this.appendValueInput('POINTS').setCheck('Array').appendField('shape from points');
      this.setPreviousStatement(true, 'CAG');
      this.setTooltip('Joins the points in a list, in order, and fills the shape in. Go around the outside edge.');
    }
  };
  OS.bs_polygon_points = function (block) {
    var points = X.num(block, 'POINTS', '[]');
    return Blockscad.renderingNow ? 'bs_points(points=' + points + ');' : 'polygon(points=' + points + ');';
  };

  // ---- toolbox ----

  var s = X.shadow;
  function point(x, y) {
    return '<block type="point_2d">' + s('X', x) + s('Y', y) + '</block>';
  }
  var THREE_POINTS = '<block type="lists_create_with"><mutation items="3"></mutation>' +
    '<value name="ADD0">' + point(0, 0) + '</value><value name="ADD1">' + point(20, 0) + '</value><value name="ADD2">' + point(10, 15) + '</value></block>';
  var REPEAT = '<block type="controls_repeat">' + s('TIMES', 5) + '</block>';
  var PATTERN = '<category name="Pattern">' +
    '<block type="bs_pattern_line">' + s('COUNT', 5) + s('GAP', 15) + '</block>' +
    '<block type="bs_pattern_circle">' + s('COUNT', 8) + s('RAD', 20) + '</block>' +
    '<block type="bs_pattern_grid">' + s('COLS', 4) + s('GAPX', 15) + s('ROWS', 3) + s('GAPY', 15) + '</block>' +
    '</category>';
  var LISTS = '<category name="Lists">' +
    '<block type="controls_forEach"></block>' +
    '<block type="lists_create_with"><mutation items="3"></mutation>' + s('ADD0', 5) + s('ADD1', 10) + s('ADD2', 15) + '</block>' +
    '<block type="lists_getIndex">' + s('AT', 1) + '</block>' +
    '<block type="lists_length"></block>' +
    point(0, 0) + THREE_POINTS +
    '</category>';
  var FROM_POINTS = '<block type="bs_polygon_points"><value name="POINTS">' + THREE_POINTS + '</value></block>';

  X.addToToolbox(function (xml, T) {
    xml = X.addToCategory(xml, T.cat2D, FROM_POINTS);
    xml = X.addToCategory(xml, T.cat2DTriangles, FROM_POINTS);
    xml = X.addAfterCategory(xml, X.MODIFY, PATTERN);
    xml = X.addToCategory(xml, T.catLoops, REPEAT);
    return X.addAfterCategory(xml, T.catLoops, LISTS);
  });
})();
