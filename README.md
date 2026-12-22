# BlocksCAD

Visual block-based 3D modeling tool. Drag and drop blocks to create OpenSCAD code, render models in real-time, and export as STL or GLB for 3D printing.

Built on [Blockly](https://developers.google.com/blockly) and [OpenSCAD](https://openscad.org/).

## What this copy adds

The `dist/` bundles are upstream BlocksCAD 1.13 builds, left as they are. No public branch
matches them, so additions live in readable files loaded after the bundles:

- `js/extra-blocks.js`: offset, round edges, hollow out, flatten to 2D, resize, sit on the
  floor, regular polygon and star, plus the toolbox, 2D/3D typing and OpenSCAD export for them.
- `js/extra-modules.js`: turns those blocks' OpenSCAD calls into geometry in the render worker.
  `dist/openscad-openjscad-translator-x1.js` is the upstream translator with one line changed so
  it asks this file about module names it does not know.
- `js/fast-booleans.js`: runs union, difference and intersection through
  [Manifold](https://github.com/elalish/manifold) (`vendor/manifold`, Apache-2.0), falling back
  to csg.js for any shape Manifold refuses.
- `js/render-worker.js`: one render worker kept warm between renders instead of a new one each time.
- `js/pick.js`: click a part of the model to select the block that made it, and the reverse.
- `js/shape-options.js`: part-way turns for rotate extrude, alignment and spacing for text.
- `js/pattern-list-blocks.js`: repeat, copies in a line, circle or grid, lists, shape from points.
- `js/sliders.js`: slider and text box blocks, with their controls over the 3D view.
- `js/picture-shape.js`: shape from picture, which reads an SVG into outlines kept in the block.
- `js/auto-render.js`: draws again after each change while the model is a quick one.
- `js/viewer-tools.js`: view buttons, Save a picture, Big blocks, and `Blockscad.setHost`, which is
  how a page around the app takes part.
- `js/print-check.js`: what would go wrong on a 3D printer, and which block did it.
- `js/code-tab.js`, `js/block-search.js`: colors and Copy on the Code tab, a search box in the toolbox.

`preview.html` loads only the files that define blocks or geometry. A new block goes there too.

## Checks

    NODE_PATH=<a node_modules with jsdom> node tests/check-export.cjs
    NODE_PATH=<a node_modules with jsdom> node tests/check-ui.cjs

The first renders every added block in the app, runs the exported file through real OpenSCAD, and
compares size and volume. It needs OpenSCAD's WebAssembly build: set `OPENSCAD_DIR`. The second
covers the parts around the blocks. Neither one can say how anything looks.
