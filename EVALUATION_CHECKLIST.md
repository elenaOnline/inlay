# Recursive evaluator checklist

Use this rubric after implementation and again after every material fix. Evaluate the running application, not only source code. A clean pass requires:

- every **Critical** item passes,
- no unresolved **High** defect,
- at least 90% of applicable **Standard** checks pass,
- build, type/lint checks, and automated tests pass,
- each failed check includes reproduction steps, expected behavior, actual behavior, severity, and evidence.

After a failed pass: group findings by root cause, fix the smallest coherent set, rerun targeted checks, then rerun this complete rubric. Do not declare clean based only on the targeted retest.

## Test matrix

Run at minimum:

- desktop: 1440 × 900, mouse/trackpad;
- compact desktop/tablet: 1024 × 768;
- narrow: 390 × 844, touch emulation;
- browser zoom: 100% and 200%;
- keyboard-only;
- reduced motion;
- fresh storage, populated storage, corrupt storage, and unavailable/full-storage simulation;
- Chromium plus one other rendering engine when available.

Seed a stress project containing three screens, 40+ objects, three nesting levels, overlaps, a concave union/polygon, labels with Unicode and HTML-special characters, and attached/unattached arrows.

## 1. Core document behavior

### Critical

- [ ] A user can create a block by dragging in every direction; preview and committed geometry match the same cells.
- [ ] A click/release in one cell creates exactly one one-cell block.
- [ ] Blocks can be selected, moved, resized, duplicated, reordered, and deleted without leaving the artboard or losing grid alignment.
- [ ] Undo and redo restore exact geometry, content, style, nesting, z-order, active screen, and grid settings for every committed mutation.
- [ ] Refresh restores the last committed project without corrupting IDs or screen order.
- [ ] Empty-state recovery always leaves at least one usable screen.

### Standard

- [ ] Preview dimensions and coordinates update correctly and do not enter history.
- [ ] Drag cancellation, lost pointer capture, and release outside the artboard leave no ghost object.
- [ ] Multi-selection toggles predictably and moving it respects bounds as one group.
- [ ] Duplicate IDs never occur after duplicate, screen duplicate, undo/redo, or restore.
- [ ] Delete with descendants follows the documented keep/delete behavior and is undoable.
- [ ] Rapid repeated operations do not produce stale selection, impossible handles, or console errors.

## 2. Grid and artboard

### Critical

- [ ] Cell-size changes visibly alter fidelity, generate the maximum complete
  square-cell count, and retain valid, nonzero object geometry.
- [ ] Grid-gap changes are visual only; model coordinates do not drift.
- [ ] Artboard size changes aspect ratio and automatically regenerates the
  complete row/column count without distorting cells.
- [ ] Hide/show grid affects only the editor view and never hides authored objects or selection.

### Standard

- [ ] All numeric fields enforce documented bounds and explain invalid input.
- [ ] Fidelity changes with existing content are previewed or otherwise clearly communicated, committed once, and undone once.
- [ ] Rounding at borders, odd grid counts, minimum grid, maximum grid, and zero gap are correct.
- [ ] The artboard scales or scrolls without becoming distorted at every viewport in the test matrix.

## 3. Screens and project workflow

### Critical

- [ ] New screen is empty and inherits the active screen’s artboard/grid settings.
- [ ] Duplicate screen preserves all content/settings while assigning new stable IDs.
- [ ] Switching screens never leaks content or selection from another screen.
- [ ] Active-screen HTML export exports only that screen.

### Standard

- [ ] Screens can be activated, renamed, created, duplicated, and deleted.
- [ ] Duplicate display names are handled without targeting the wrong screen.
- [ ] The last screen cannot be deleted into an unusable state.
- [ ] Deleting the active screen activates a predictable neighbor and undo restores both.
- [ ] Long screen names and many screens remain operable without blowing out the panel.

## 4. Nesting, overlap, and z-order

### Critical

- [ ] Drawing fully inside one block nests under the smallest enclosing block.
- [ ] Intentional overlap can remain a sibling and paints in explicit z-order.
- [ ] Moving a parent moves descendants exactly once and retains relative geometry.
- [ ] Moving a child outside detaches it; moving into an unambiguous container reparents it.
- [ ] Parent resize cannot silently clip, hide, or orphan descendants.
- [ ] Exported DOM nesting and paint order match the editor.

### Standard

- [ ] Clicking overlap selects the topmost object; stacked-object cycling reaches every object.
- [ ] Z-order commands operate among siblings and persist through refresh/export.
- [ ] Reparenting cannot create a cycle or move a parent into its descendant.
- [ ] Selection chrome makes parent versus child understandable without visual clutter.
- [ ] Three or more nesting levels remain editable and keyboard-navigable.

## 5. Specialized tools

### Union — Critical

- [ ] Edge-touching or overlapping same-parent blocks union into one region with internal borders removed.
- [ ] Disconnected, corner-only, cross-parent, unsupported-hole, or invalid selections are rejected without data loss.
- [ ] Undo restores every source block and redo recreates the exact result.

### Union — Standard

- [ ] Primary selection’s style/label behavior is explained and applied consistently.
- [ ] Concave output selects, moves, recolors, persists, and exports correctly.

### Custom block / pen — Critical

- [ ] Clicks snap to grid intersections and preview only horizontal/vertical
  segments; close, remove-last-point, cancel, and commit work.
- [ ] Fewer than three non-collinear points and self-intersections cannot create
  a misleading block.
- [ ] A valid result is composed only of occupied square cells, uses normal
  block styling, and survives persistence/export.
- [ ] Every exposed side has a direct-manipulation handle that grows or trims
  that run without producing disconnection or holes.

### Text — Critical

- [ ] Labels snap to all nine anchor positions and preserve exact entered text safely.
- [ ] Commit and cancel have distinct, predictable behavior; empty labels do not leave ghosts.

### Text — Standard

- [ ] Long text wraps or expands according to the model and remains editable.
- [ ] Unicode, quotes, ampersands, and `<script>` text survive round-trip without execution.

### Arrows — Critical

- [ ] Creation previews the actual orthogonal arrow, and the committed result
  has no default label.
- [ ] Endpoint handles move endpoints between cell centers.
- [ ] Dragging any path handle keeps both endpoints in their original cells;
  dragging a first/last segment adds a new leg.
- [ ] Stroke width changes the visible connector thickness immediately and
  exports as the same numeric width.
- [ ] Arrow selection has no rectangular bounding box and its inspector omits
  inapplicable block controls.

### Styling — Critical

- [ ] Color, opacity, and native element choice apply to the selected block(s),
  persist, undo, and export.
- [ ] Placeholder styles remain unmistakably low fidelity and never depend on color alone.

### Styling — Standard

- [ ] Every offered element has a recognizable preview, an accessible name,
  and a useful empty state.
- [ ] Opacity affects authored fill as specified without reducing handle/focus contrast.

## 6. Interaction coherence

### Critical

- [ ] Active tool is always apparent; `Escape` reliably cancels gesture → Select tool → parent/clear selection in the documented order.
- [ ] Keyboard shortcuts do not trigger while typing in fields.
- [ ] Selection, hover, focus, authored stroke, grid, and invalid preview are visually distinguishable.
- [ ] The user cannot accidentally author objects while operating a panel or scrollbar.

### Standard

- [ ] Tool persistence is consistent across Block, Text, Arrow, and Pen.
- [ ] Every drag uses pointer capture or equivalent robust handling.
- [ ] Resize handles have correct cursors and do not jump when dragged across an opposite edge.
- [ ] Contextual controls update immediately when selection changes and never edit a stale object.
- [ ] Destructive actions are reversible or confirmed in proportion to consequence.
- [ ] Tooltips use plain labels plus shortcuts and do not cover the active work.
- [ ] Empty-state guidance is brief and disappears after first creation.

## 7. Visual design and “artisan tool” fit

### Critical

- [ ] At a two-second glance, the artboard is the primary surface and the active screen/tool are understandable.
- [ ] Panels never visually overpower or obscure the working area.
- [ ] The grid remains legible behind blocks without competing with their borders.
- [ ] Hidden-grid view produces a clean, presentation-worthy wireframe.

### Standard

- [ ] Spacing, radii, line weights, icon sizes, and typography follow a small consistent token set.
- [ ] The interface avoids dashboard cards, decorative gradients, excessive shadows, or fake production UI.
- [ ] Selected and unselected states remain clear across every offered block color.
- [ ] Screen list, tool tray, inspector, menus, and notices share one visual language.
- [ ] Empty, sparse, dense, and deeply nested canvases all retain hierarchy.
- [ ] Animations are subtle, purposeful, interruptible, and absent under reduced motion.

## 8. Responsive behavior

### Critical

- [ ] No primary action is clipped, unreachable, or permanently off-screen at any test viewport.
- [ ] Narrow layouts convert persistent panels to closable drawers/sheets.
- [ ] Canvas geometry remains accurate after viewport resize and orientation change.
- [ ] 200% zoom retains access to tools, screen switcher, inspector, and export.

### Standard

- [ ] Canvas can be scrolled/panned without the page chrome moving unpredictably.
- [ ] Touch targets meet 44 × 44 px and gestures do not depend on hover.
- [ ] Desktop controls do not become comically large or waste the working area.
- [ ] Safe-area insets and virtual keyboard do not strand dialog or inline text actions.

## 9. Accessibility

### Critical

- [ ] Every pointer-authored operation has a keyboard or numeric-control path.
- [ ] All interactive elements expose correct accessible name, role, value/state, and disabled state.
- [ ] Focus is visible, never trapped unintentionally, and returns sensibly after drawers, menus, delete, and export.
- [ ] Essential text, focus, boundaries, and states meet WCAG 2.1 AA contrast.
- [ ] Tool state, selected state, errors, and save status are not communicated by color alone.

### Standard

- [ ] Tab and toolbar arrow-key order follows the documented focus model.
- [ ] Canvas-object focus announces type, label/style, coordinates, dimensions, and nesting level without excessive chatter.
- [ ] Live regions do not announce every pointer-move preview.
- [ ] Errors are associated with their inputs and remain until resolved.
- [ ] At 200% zoom, content reflows without loss of information or functionality.
- [ ] Reduced-motion preference removes nonessential movement.
- [ ] Exported HTML has a title, main landmark, useful nested structure, safe text, and hidden decorative glyphs.
- [ ] Automated accessibility scan has no serious/critical violations; manual keyboard and screen-reader smoke tests also pass.

## 10. Persistence and recovery

### Critical

- [ ] Every committed edit autosaves or clearly reports failure without losing the in-memory document.
- [ ] Schema validation rejects corrupt persisted records and recovers as much valid content as possible.
- [ ] Refresh during a gesture restores the last committed state, never partial geometry.
- [ ] Storage-full/unavailable behavior leaves export available and never falsely says “Saved.”

### Standard

- [ ] Save-status messaging is accurate, calm, and not announced excessively.
- [ ] Stored projects support versioning/migration rather than assuming one eternal schema.
- [ ] Large stress projects save and restore within a reasonable interaction budget.
- [ ] Undo/redo stacks have a deliberate refresh policy and never replay against mismatched IDs.

## 11. HTML export

### Critical

- [ ] The download is one standalone UTF-8 HTML file with no network or server dependency.
- [ ] Opening it directly from disk visually matches the active screen’s blocks, nesting, overlaps, styles, labels, arrows, unions, and polygons.
- [ ] Markup includes inspectable screen dimensions, grid dimensions, stable IDs, object types, integer coordinates, z-order, and source polygon/union data.
- [ ] User content is escaped; adversarial labels cannot inject elements, attributes, CSS, or script.
- [ ] No editor chrome, private persisted state, or unrelated screens leak into the file.

### Standard

- [ ] Designed aspect ratio is preserved and the layout scales down responsively.
- [ ] Grid is omitted by default; the optional grid setting is explicit and deterministic.
- [ ] Repeated exports of unchanged state are structurally equivalent.
- [ ] Empty screens, special-character names, Unicode, nested blocks, maximum grid, and concave shapes export successfully.
- [ ] The filename is safe and useful across macOS, Windows, and Linux conventions.
- [ ] HTML validates to the practical extent possible and produces no console errors when opened.
- [ ] Optional screen intent is escaped into inspectable metadata without changing the rendered layout.
- [ ] The export distinguishes authoritative structure from illustrative wireframe styling.
- [ ] The copied agent note names the exported file, includes the screen intent when present, and preserves that distinction.

## 12. Technical quality

### Critical

- [ ] Production build, TypeScript checking, lint, and automated tests pass with no ignored fatal errors.
- [ ] No runtime console errors or unhandled promise rejections occur in the full evaluator workflow.
- [ ] Pointer and keyboard listeners are cleaned up; repeated mounting/screen switching does not multiply handlers.
- [ ] State transformations are deterministic and do not mutate stale or shared screen objects.

### Standard

- [ ] Model, rendering, persistence, interaction state, and export serialization have clear boundaries.
- [ ] IDs are stable and generated in one deliberate place.
- [ ] Geometry, nesting, union, grid-remap, migration, and export escaping have focused unit tests.
- [ ] Core user workflows have browser-level tests, including undo/redo and refresh.
- [ ] No secrets, trackers, external runtime dependencies, or unnecessary backend are introduced.
- [ ] Bundle and interaction performance are proportionate to a focused editor; dragging remains visually responsive under the stress project.
- [ ] Source has no abandoned starter UI, dead controls, misleading placeholders, or TODOs on P0 paths.
- [ ] Responsive and accessibility behavior is implemented in product code, not only described in comments.

## Final adversarial walkthrough

Complete this without reloading or opening developer tools:

1. Start from fresh storage and create a desktop screen.
2. Draw a container, nested blocks, and an intentionally overlapping sibling.
3. Resize and move the parent; detach and reparent a child.
4. Turn blocks into `img`, `button`, text `input`, and range `input` elements
   with different colors/opacities.
5. Export HTML and confirm those blocks are the selected native tags rather
   than generic sections with labels.
6. Create a concave union, an orthogonal custom block, a Unicode label containing
   `<>&"'`, and a segmented arrow with a newly inserted start/end bend.
7. Duplicate the screen, rename it, alter fidelity and artboard ratio, then undo and redo.
8. Navigate the active screen entirely by keyboard, edit numeric geometry, and cycle stacked selection.
9. Hide the grid and verify the wireframe remains clear.
10. Refresh and compare every object, relationship, and setting.
11. Export HTML, open it from disk with network disabled, inspect its structure, and compare its rendering.
12. Repeat at 200% zoom and the narrow viewport.
13. Simulate failed storage, make another edit, verify honest status, and export without losing work.

A clean evaluation records environment, commit/state identifier, automated command results, screenshots for the major viewports, accessibility scan output, exported sample, and “0 Critical / 0 High” unresolved findings.
