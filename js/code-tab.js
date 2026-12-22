// The Code tab: colors, Copy, and Open in OpenSCAD.

(function () {
  var SHAPES = /^(cube|sphere|cylinder|polyhedron|square|circle|polygon|text|import|linear_extrude|rotate_extrude|hull|minkowski|union|difference|intersection|translate|rotate|scale|resize|mirror|multmatrix|color|offset|projection)$/;
  var WORDS = /^(module|function|for|intersection_for|if|else|let|each|true|false|undef|use|include|return)$/;
  var TOKENS = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*")|(\b\d+\.?\d*(?:e[-+]?\d+)?\b)|([A-Za-z_$][\w$]*)/g;

  function colored(code) {
    var out = document.createDocumentFragment(), from = 0;
    function add(text, kind) {
      if (!text) return;
      if (!kind) return out.appendChild(document.createTextNode(text));
      var span = document.createElement('span');
      span.className = 'c-' + kind;
      span.textContent = text;
      out.appendChild(span);
    }
    code.replace(TOKENS, function (all, comment, string, number, name, at) {
      var kind = comment ? 'comment' : string ? 'string' : number ? 'number' : SHAPES.test(name) ? 'shape' : WORDS.test(name) ? 'word' : null;
      if (!kind) return all;
      add(code.slice(from, at));
      add(all, kind);
      from = at + all.length;
      return all;
    });
    add(code.slice(from));
    return out;
  }

  function copy(text) {
    function oldWay() {
      var area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      area.remove();
      Blockscad.tell(ok ? 'Copied.' : 'This browser would not copy it. Select the code and press Ctrl+C.');
    }
    // Inside a frame the clipboard can be there and still refuse.
    if (!navigator.clipboard || !navigator.clipboard.writeText) return oldWay();
    navigator.clipboard.writeText(text).then(function () { Blockscad.tell('Copied.'); }, oldWay);
  }

  function button(text, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'bs-btn';
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  function openInOpenSCAD() {
    var code = Blockscad.codeForOutput();
    if (!code.trim()) return Blockscad.tell('Add some blocks first.');
    Blockscad.host.openInOpenSCAD(code, $('#project-name').val() || 'BlocksCAD model');
  }

  function show() {
    var pane = document.getElementById('openScadPre');
    if (!pane) return;
    var code = Blockscad.codeForOutput();
    var bar = document.createElement('div');
    bar.id = 'bs-code-bar';
    bar.appendChild(button('Copy', function () { copy(code); }));
    if (Blockscad.host.openInOpenSCAD) bar.appendChild(button('Open in OpenSCAD', openInOpenSCAD));
    if (Blockscad.exportNotes.length) {
      var notes = document.createElement('ul');
      notes.id = 'bs-code-notes';
      Blockscad.exportNotes.forEach(function (n) {
        var li = document.createElement('li');
        li.textContent = n;
        notes.appendChild(li);
      });
      bar.appendChild(notes);
    }
    pane.textContent = '';
    pane.appendChild(bar);
    var body = document.createElement('div');
    body.id = 'bs-code';
    body.appendChild(colored(code));
    pane.appendChild(body);
  }
  Blockscad.showCode = show;

  function isOpen() {
    var pane = document.getElementById('openScadPre');
    return !!pane && pane.classList.contains('active');
  }

  window.addEventListener('load', function () {
    var waiting = setInterval(function () {
      if (!Blockscad.workspace || !document.getElementById('displayCode')) return;
      clearInterval(waiting);
      // After upstream's own click handler, which fills the tab with plain text.
      $('#displayCode').on('click', show);
      // The sliders sit beside this tab, and a render measures what some lines need.
      var later = null;
      function again() {
        clearTimeout(later);
        later = setTimeout(function () { if (isOpen()) show(); }, 150);
      }
      Blockscad.workspace.addChangeListener(function (e) { if (e.type !== Blockly.Events.UI) again(); });
      document.body.addEventListener('renderDone', again);
      window.addEventListener('bs-host', again);
    }, 100);
  });
})();
