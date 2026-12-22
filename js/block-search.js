// A search box at the top of the toolbox. Results open where a category's blocks would.

(function () {
  // Words a student may type that are not on the block.
  var ALSO = {
    cube: 'box block brick rectangle', sphere: 'ball round', cylinder: 'tube rod pole pipe cone', simple_cylinder: 'tube rod pole',
    torus: 'donut ring', square: 'rectangle box flat', circle: 'round flat disc', translate: 'move position shift',
    fancy_rotate: 'turn spin', simple_rotate: 'turn spin', scale: 'bigger smaller size stretch', bs_resize: 'bigger smaller size exact scale',
    difference: 'subtract cut hole remove minus', union: 'join combine add together', intersection: 'overlap common',
    bs_round_edges: 'fillet smooth soft bevel corners', bs_shell: 'hollow empty thickness box', bs_on_floor: 'drop bed plate print bottom',
    bs_offset: 'outline grow bigger border', bs_projection: 'flatten shadow', linearextrude: '3d thick height', rotateextrude: 'spin vase lathe revolve',
    bs_text: 'words letters name font', bs_3dtext: 'words letters name font', bs_picture: 'svg image logo drawing import', stl_import: 'model file upload',
    bs_slider: 'variable customize parameter number', bs_textbox: 'variable customize parameter name words',
    bs_pattern_line: 'row repeat copies array', bs_pattern_circle: 'ring repeat copies gear around array', bs_pattern_grid: 'rows columns repeat copies array',
    controls_repeat: 'loop again', controls_for: 'loop count', controls_forEach: 'loop list', controls_if: 'condition else', bs_star: 'point',
    bs_regular_polygon: 'hexagon octagon pentagon', bs_polygon_points: 'coordinates custom draw', color: 'paint', color_rgb: 'paint', hull: 'wrap stretch around',
    math_random_int: 'dice chance', math_arithmetic: 'plus minus times divide add multiply', variables_set: 'store', bs_mirror: 'flip reflect'
  };
  // Categories that fill themselves have nothing in the toolbox xml to find.
  var UNLISTED = ['bs_slider', 'bs_textbox', 'variables_set', 'variables_get', 'procedures_defnoreturn', 'procedures_defreturn'];

  var index = null, indexedTree = null;

  function wordsOf(xml, headless) {
    var type = xml.getAttribute('type');
    var text = '';
    // Reading the block itself keeps this right in every language the app has.
    try {
      var block = Blockly.Xml.domToBlock(xml, headless);
      text = block.getDescendants().slice(0, 1).map(function (b) {
        return b.inputList.map(function (input) {
          return input.fieldRow.map(function (f) { return f.getText(); }).join(' ');
        }).join(' ');
      }).join(' ');
      block.dispose();
    } catch (e) {}
    return (text + ' ' + type.replace(/^bs_/, '').replace(/_/g, ' ') + ' ' + (ALSO[type] || '')).toLowerCase();
  }

  function build() {
    var tree = Blockscad.workspace.options.languageTree;
    if (index && indexedTree === tree) return;
    index = [];
    indexedTree = tree;
    var seen = {};
    var headless = new Blockly.Workspace();
    Blockly.Events.disable();
    try {
      [].forEach.call(tree.getElementsByTagName('category'), function (cat) {
        [].forEach.call(cat.children, function (xml) {
          if (xml.tagName.toLowerCase() !== 'block') return;
          var key = Blockly.Xml.domToText(xml);
          if (seen[key]) return;
          seen[key] = seen[xml.getAttribute('type')] = true;
          index.push({ xml: xml, words: wordsOf(xml, headless), group: (cat.getAttribute('name') || '').toLowerCase() });
        });
      });
      UNLISTED.forEach(function (type) {
        if (seen[type] || !Blockly.Blocks[type]) return;
        var xml = Blockly.Xml.textToDom('<xml><block type="' + type + '"></block></xml>').firstChild;
        index.push({ xml: xml, words: wordsOf(xml, headless), group: '' });
      });
    } finally {
      Blockly.Events.enable();
      headless.dispose();
    }
  }

  // Best first: a word that starts with what was typed, then one that holds it, then the category.
  function find(text) {
    build();
    var parts = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length) return [];
    return index.map(function (item, i) {
      var score = 0;
      var all = parts.every(function (p) {
        var s = (' ' + item.words).indexOf(' ' + p) >= 0 ? 3 : (p.length > 2 && item.words.indexOf(p) >= 0 ? 2 : (item.group.indexOf(p) === 0 ? 1 : 0));
        score += s;
        return s > 0;
      });
      return { item: item, score: all ? score : 0, i: i };
    }).filter(function (r) { return r.score; }).sort(function (a, b) { return b.score - a.score || a.i - b.i; }).slice(0, 12)
      .map(function (r) { return r.item; });
  }
  Blockscad.findBlocks = function (text) {
    return find(text).map(function (item) { return item.xml.getAttribute('type'); });
  };

  function addBox() {
    var toolbox = Blockscad.workspace.toolbox_;
    var holder = document.createElement('div');
    holder.id = 'bs-search';
    var input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Find a block';
    input.setAttribute('aria-label', 'Find a block');
    var none = document.createElement('div');
    none.setAttribute('role', 'status');
    holder.appendChild(input);
    holder.appendChild(none);
    // The toolbox closes the open drawer on any press, and the page has letter shortcuts.
    ['mousedown', 'pointerdown', 'touchstart', 'keydown', 'keypress', 'keyup'].forEach(function (type) {
      holder.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    function search() {
      var text = input.value.trim();
      var found = find(text);
      toolbox.tree_.setSelectedItem(null);
      none.textContent = text && !found.length ? 'No block found' : '';
      if (found.length) toolbox.flyout_.show(found.map(function (item) { return item.xml; }));
      else toolbox.flyout_.hide();
    }
    input.addEventListener('input', search);
    input.addEventListener('focus', function () { if (input.value.trim()) search(); });
    input.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      input.value = '';
      search();
    });
    var div = toolbox.HtmlDiv;
    div.insertBefore(holder, div.firstChild);
    // Blockly makes the toolbox as tall as the block area thinks it is. Where that runs past the
    // window, the last categories were out of reach and there was nothing to scroll.
    var position = toolbox.position;
    toolbox.position = function () {
      position.apply(this, arguments);
      div.style.maxHeight = Math.max(120, window.innerHeight - div.getBoundingClientRect().top) + 'px';
    };
    div.addEventListener('wheel', function (e) {
      if (div.scrollHeight <= div.clientHeight || e.ctrlKey) return;
      div.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      e.preventDefault();
    }, { passive: false });
    toolbox.position();
    document.getElementById('blocklyDiv').addEventListener('pointerdown', function (e) {
      if (document.activeElement === input && !holder.contains(e.target)) input.blur();
    }, true);
  }

  window.addEventListener('load', function () {
    var waiting = setInterval(function () {
      if (!Blockscad.workspace || !Blockscad.workspace.toolbox_ || !Blockscad.workspace.toolbox_.HtmlDiv) return;
      clearInterval(waiting);
      addBox();
    }, 100);
  });
})();
