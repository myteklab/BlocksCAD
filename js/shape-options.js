// More options on blocks upstream already has: an angle for rotate extrude, and alignment and
// letter spacing for 2D and 3D text. Projects saved before these existed open unchanged.

(function () {
  var OS = Blockly.OpenSCAD;
  var X = Blockscad.ExtraBlocks;

  // ---- rotate extrude part of the way round ----

  var revolveInit = Blockly.Blocks.rotateextrude.init;
  Blockly.Blocks.rotateextrude.init = function () {
    revolveInit.call(this);
    X.numberInput(this, 'ANGLE', 'angle');
    this.moveInputBefore('ANGLE', 'A');
    this.setTooltip('Spins a 2D shape around an axis, like a potter\'s wheel. 360 goes all the way round, 180 makes half. Keep the shape to the right of the middle.');
  };

  OS.rotateextrude = function (block) {
    var faces = X.num(block, 'FACES', 30);
    // An older project has nothing in the angle slot, which means all the way.
    var angle = OS.valueToCode(block, 'ANGLE', OS.ORDER_ATOMIC) || '360';
    if (Number(angle) === 0) Blockscad.illegalValue.push(block.getInputTargetBlock('ANGLE').id);
    if (Number(angle) === 360) return X.wrapStatement(block, 'rotate_extrude($fn=' + faces + ')');
    if (Blockscad.renderingNow) return X.wrapStatement(block, 'bs_revolve(angle=' + angle + ', $fn=' + faces + ')');
    return X.wrapStatement(block, 'rotate_extrude(angle=' + angle + ', $fn=' + faces + ')');
  };

  X.addToToolbox(function (xml) {
    return xml.replace(/(<block type="rotateextrude">)([\s\S]*?<\/block>)/, '$1' + X.shadow('ANGLE', 360) + '$2');
  });

  // ---- text ----

  // 'false' and 'true' are what upstream saved for this field.
  var ACROSS = [['left', 'false'], ['centered', 'true'], ['right', 'right']];
  var DOWN = [['on the line', 'baseline'], ['top', 'top'], ['middle', 'center'], ['bottom', 'bottom']];

  function addTextOptions(type) {
    var init = Blockly.Blocks[type].init;
    Blockly.Blocks[type].init = function () {
      init.call(this);
      var across = this.getField('CENTERDROPDOWN');
      across.menuGenerator_ = ACROSS;
      across.setValue('false');
      across.setText('left'); // it still showed upstream's name for this value, "not centered"
      this.appendDummyInput('OPTIONS').setAlign(Blockly.ALIGN_RIGHT)
        .appendField(new Blockly.FieldDropdown(DOWN), 'VALIGN')
        .appendField(' letter spacing')
        .appendField(new Blockly.FieldTextInput('1', spacingValue), 'SPACING');
      // "Centered" used to be one choice for both directions, and a project saved then names only
      // this field. Its up-and-down part follows along unless something else was picked.
      var down = this.getField('VALIGN');
      var setValue = across.setValue;
      across.setValue = function (v) {
        var was = this.getValue();
        setValue.call(this, v);
        if (v === was) return;
        if (v === 'true' && down.getValue() === 'baseline') down.setValue('center');
        else if (v === 'false' && was === 'true' && down.getValue() === 'center') down.setValue('baseline');
      };
    };
  }
  function spacingValue(text) {
    var n = parseFloat(text);
    return isFinite(n) && n > 0 ? String(Math.min(n, 20)) : null;
  }
  addTextOptions('bs_text');
  addTextOptions('bs_3dtext');

  function textCode(block) {
    var text = X.num(block, 'TEXT', '""');
    var typed = text[0] === '"' && text[text.length - 1] === '"';
    if (!typed) text = 'str(' + text + ')';
    var size = X.positive(block, 'SIZE', 10);
    var font = Blockscad.fontName[parseInt(block.getFieldValue('FONT'), 10)];
    var across = { 'false': 'left', 'true': 'center', right: 'right' }[block.getFieldValue('CENTERDROPDOWN')];
    var down = block.getFieldValue('VALIGN');
    var spacing = Number(block.getFieldValue('SPACING')) || 1;
    var plain = spacing === 1 && ((across === 'left' && down === 'baseline') || (across === 'center' && down === 'center'));
    // Upstream's text() stops with a code error when there is nothing to draw, which a variable
    // can be at any time and an empty text block always is. Ours says so in words.
    if (Blockscad.renderingNow && (!plain || !typed || !text.slice(1, -1).trim())) {
      return 'bs_text(text=' + text + ', size=' + size + '*0.75, font="' + font + '", halign="' + across + '", valign="' + down + '", spacing=' + spacing + ');\n';
    }
    return '// size is multiplied by 0.75 because OpenSCAD font sizes are in points\n' +
      'text(' + text + ', font="' + font + '", size=' + size + '*0.75' +
      (across === 'left' ? '' : ', halign="' + across + '"') +
      (down === 'baseline' ? '' : ', valign="' + down + '"') +
      (spacing === 1 ? '' : ', spacing=' + spacing) + ');\n';
  }

  OS.bs_text = textCode;
  OS.bs_3dtext = function (block) {
    var height = X.positive(block, 'THICKNESS', 2);
    return 'linear_extrude(height=' + height + ', twist=0, center=false){\n  ' + textCode(block) + '}\n';
  };
})();
