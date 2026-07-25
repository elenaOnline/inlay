# Gridcraft

Gridcraft is a compact, grid-first wireframing studio for sketching application
and website layouts. It favors a small set of composable spatial tools over the
complexity of a full design suite.

## What it does

- Draw, select, move, resize, overlap, nest, duplicate, reorder, and delete
  grid-aligned blocks.
- Create semantic block styles including containers, images, buttons, inputs,
  cards, navigation, video, and sliders.
- Add anchored text, routed arrows, and closed pen shapes.
- Shift-select connected blocks and union them into concave compound shapes.
- Manage multiple screens that share the current grid settings.
- Adjust fidelity, cell gap, grid visibility, canvas size, and zoom.
- Work with pointer, touch, or keyboard controls.
- Autosave validated project data in the browser.
- Export any screen as standalone, responsive HTML with embedded CSS and
  machine-readable grid metadata.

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

Gridcraft intentionally stores projects locally and exports static HTML. It
does not require an account, database, or analytics service.
