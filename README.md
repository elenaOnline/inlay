# Inlay

Inlay is a compact, grid-first wireframing studio for sketching application
and website layouts. It favors a small set of composable spatial tools over the
complexity of a full design suite.

## What it does

- Draw, marquee-select, move, resize, overlap, nest, duplicate, reorder, and
  delete grid-aligned blocks without disturbing authored layer order.
- Keep layout regions as one default nestable block, or turn them into native
  elements such as headings, images, buttons, inputs, selects, video, progress,
  and dividers when the element’s behavior matters.
- Add anchored text, Figma-style routed arrows, and click-to-close orthogonal
  custom blocks.
- Shift-select connected blocks, union them into concave compound shapes, and
  reshape each exposed union edge independently.
- Manage, inline-rename, and duplicate multiple screens that share the current
  grid settings.
- Capture each screen's intent, carry it into the exported file, and copy a
  concise agent note that explains how to interpret the handoff.
- Adjust cell size, cell gap, grid visibility, canvas size, and focal zoom. The
  maximum complete row/column count is generated automatically and every cell
  stays square.
- Work with pointer, touch, or keyboard controls.
- Keep canvas and selection settings one click apart, with contextual tool
  guidance, fitted screen changes, and focused multi-selection actions.
- Autosave validated project data in the browser.
- Export any screen as standalone, exact-layout HTML whose blocks are the
  selected native elements, with embedded CSS, machine-readable intent, grid
  metadata, and an explicit structure-over-styling handoff contract.

## Run locally

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Quality checks

```bash
npm run lint
npx tsc --noEmit
npm test
```

`npm test` creates a production build, verifies the server-rendered product,
tests the live persistence and export implementations, and runs the independent
model-operation suite.

## Project notes

- `PRODUCT.md` records the product model and interaction decisions.
- `EVALUATION_CHECKLIST.md` contains the evaluator rubric.
- `app/WireframeStudio.tsx` contains the shipped editor and standalone HTML
  exporter.
- `app/lib/studio.ts` contains framework-independent model operations.
- `app/lib/geometry.ts` contains the square-grid, union, connector, and polygon
  geometry primitives.

Inlay intentionally stores projects locally and exports static HTML. It
does not require an account, database, or analytics service.
