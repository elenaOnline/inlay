# Product definition: Inlay

## The product in one sentence

Inlay is a focused, browser-based wireframing instrument for composing screens from grid-snapped blocks, annotating them just enough to communicate intent, and exporting a clean, inspectable HTML representation.

It is for a designer, product thinker, or agent collaborator who needs to answer “what goes where?” before visual design or production code. The core loop is:

1. choose an artboard and grid,
2. drag blocks into a layout,
3. annotate or style the few blocks that need clarification,
4. duplicate the screen to explore a variation,
5. export the layout as HTML.

The supplied sketches correctly make the artboard the visual center of gravity. Controls should feel like a quiet workbench around it, not an application dashboard.

## Product principles

- **The grid is a constraint, not decoration.** Every authored object resolves to grid coordinates or grid anchors.
- **Fast roughing-out beats precision theater.** Creating, moving, resizing, duplicating, undoing, and comparing screens must be immediate.
- **Low fidelity is intentional.** Native HTML elements communicate structure
  and behavior without pretending to be a component library.
- **State is visible and reversible.** Active tool, selection, save status, hidden grid state, and destructive transformations are never implicit.
- **HTML is an interchange format.** Exported files are readable by a person, browser, or coding agent without Inlay.
- **Progressive disclosure preserves calm.** Common actions stay close; uncommon properties live in a contextual panel or menu.

## Scope boundary

Inlay is not a Figma replacement. It does not include freeform bezier drawing, production typography, reusable component systems, multiplayer editing, comments, developer inspection, prototyping transitions, plugins, or pixel-level visual design.

The useful object vocabulary stays intentionally small:

- rectangular block,
- union or orthogonal custom block,
- text label,
- arrow,
- a short list of semantic placeholder styles.

## Information model

### Project

A project is the locally persisted document. It owns an ordered list of screens and the last active screen. A v1 project does not require an account or backend.

### Screen

A screen owns:

- a unique stable ID and editable name,
- an optional plain-language intent describing what the screen should help a
  person accomplish,
- artboard width and height,
- square-cell size, generated columns/rows, and visual gap,
- ordered blocks, labels, and arrows,
- per-screen background and block palette if supported.

“New screen” creates an empty screen using the active screen’s artboard and grid settings. “Duplicate screen” copies its settings and content with new IDs. Screen names are unique only by ID; duplicate display names are allowed.

Grid visibility and zoom are workspace view preferences, not exported screen content. They may persist locally but do not change the model.

### Grid

“Fidelity” is controlled by **Cell size**. Columns and rows are derived as the
maximum number of complete square cells that fit the artboard; users never
manually reconcile two independent counts. “Gap” is the visible spacing
between cells; the interface calls it **Cell gap**.

- Blocks occupy integer cell ranges.
- Coordinates are zero-based from the top-left: `x` increases right and `y` increases down.
- Labels may use a nine-point cell anchor. Arrow endpoints remain at cell
  centers so path editing cannot silently move them within or out of a cell.
- Grid gap changes appearance only. It does not change an object’s logical coordinates.
- Artboard size changes the designed aspect ratio and automatically adds or
  removes complete rows and columns at the current cell size. Existing content
  stays in its cells where possible and is clamped only when the artboard
  becomes too small.
- Changing cell size proportionally remaps existing coordinates, rounds them to
  valid cells, enforces a one-cell minimum, and is one undoable transaction.

Practical bounds for v1: 24–64 px cells, up to 96 generated columns or rows,
0–16 px gap, and 280–1920 px artboard dimensions.

### Block

A block is a grid-aligned region with:

- geometry,
- style token,
- stroke, fill, and opacity,
- optional short label,
- z-order,
- optional parent block.

Rectangles are the default. Union and pen operations create orthogonal regions
represented as occupied square cells. The renderer never stores a free-angle
pen result.

## Resolved interaction rules

### Tool state

The current tool is always visibly active. `V` selects, `B` draws a rectangular block, `T` places text, `A` draws an arrow, and `P` draws a polygon. Tools remain active for repeated use until `Escape` or `V`. Repeated `Escape` presses follow one exact state machine: cancel an in-progress gesture or inline edit; return a non-Select tool to Select; move selection from a nested object to its parent; then clear selection.

Tooltips expose the label and shortcut. Shortcuts do not fire while typing in a text or number field.

### Block creation

- In Block mode, pointer-down in any cell and drag in any direction previews the snapped rectangle.
- Releasing commits one block. A press and release in one cell creates a one-cell block.
- The preview shows occupied cells and dimensions such as `6 × 3`.
- Leaving the artboard clamps the preview to its bounds; it never creates off-canvas geometry.
- Drawing inside exactly one block creates a child of the smallest enclosing block. Holding `Alt/Option` while finishing forces a top-level overlapping sibling.
- Zero-area, invalid, or cancelled gestures create nothing and do not pollute undo history.

### Selection and direct manipulation

- Click selects the topmost object under the pointer.
- `Shift`-click toggles objects in a multi-selection.
- Repeated `Alt/Option`-click cycles through stacked objects under the pointer.
- Dragging an empty area in Select mode creates a selection marquee.
- Selected rectangular blocks show eight quiet resize handles. Moving or resizing snaps to the grid and shows coordinates/dimensions.
- Arrow keys move selection one cell. `Shift` + arrow resizes from the trailing edge. The properties panel provides numeric `x`, `y`, `width`, and `height` for keyboard-only precision.
- `Delete` or `Backspace` deletes selected objects. Deletion is undoable.
- `Command/Ctrl+D` duplicates in place, selects the copy, and offsets it one cell when space permits.
- `[` sends backward; `]` brings forward. Menu commands also expose Send to back / Bring to front.

Selection chrome must be visually distinct from the authored block stroke and remain visible when the grid is hidden.

### Move, resize, and overlap

Blocks may overlap. Overlap alone does not create containment. Overlapping siblings use explicit z-order, preserved in persistence and export.

Moving a parent moves all descendants by the same grid delta. Moving a child fully outside its parent detaches it on drop; moving it into exactly one enclosing block reparents it to the smallest enclosure. Ambiguous equal enclosures preserve the existing parent and announce the ambiguity.

A parent cannot be resized smaller than the bounding box of its descendants. This prevents silently hiding or orphaning nested content. The blocked edge stops at the child boundary and explains why.

### Nesting semantics

Containment is both visual and structural:

- A child is fully geometrically enclosed by its parent.
- Nested blocks appear inside their parent in exported HTML.
- Clicking the visible child selects the child first. `Escape` moves selection to its parent before clearing it.
- Parent styling never cascades into child styling.
- Z-order is meaningful among siblings only. A child always paints above its parent fill.
- Deleting a parent prompts a non-modal choice when it has descendants: **Delete all** or **Keep children** (promote them to the parent’s level). Cancelling leaves the document unchanged.

### Union

Union combines two or more selected blocks into one visual block.

- Inputs must be leaf blocks on the same parent level and their occupied regions must touch by an edge or overlap.
- Corner-only or disconnected selections are rejected rather than invisibly bridged.
- The result is the geometric union with internal borders removed, including concave shapes and holes if the renderer supports them.
- The primary selection supplies style, label, and z-order. If selected styles differ, the preview states that the primary style will win.
- Original blocks are replaced only on commit, and the entire operation is one undo step.

If v1 cannot faithfully represent holes, union must reject a selection that produces one; it must not export misleading geometry.

### Custom block / pen

The pen creates a closed, orthogonal block, not an open illustration:

- Click grid intersections to add vertices.
- Pointer movement previews the next horizontal/vertical segment. A diagonal
  pointer move inserts a right-angle elbow.
- Click the first point or press `Enter` to close; `Backspace` removes the latest point; `Escape` cancels.
- At least three non-collinear points are required.
- Self-intersecting polygons are rejected with the conflicting segment highlighted.
- On close, the outline is rasterized into occupied square cells. The result
  therefore has the same fill, stroke, opacity, corner, semantic style,
  persistence, and export behavior as another block.
- Every exposed side gets a path handle. Dragging one handle grows or trims
  only that run while rejecting disconnected or holed results.

### Text labels

Text is an annotation object, not rich typography. Place it at a nine-point cell anchor, type inline, and commit with `Command/Ctrl+Enter` or by leaving the editor. `Escape` restores the previous value.

Text supports content, alignment, and three emphasis levels (caption, body, heading). Empty committed labels are removed. Long text wraps within an optional grid-aligned width; it never silently overflow-clips.

### Arrows

Arrows explain flow and relationships. A drag previews and commits the actual
rounded orthogonal connector; no rectangle stand-in appears. Start and end snap
to cell centers and have dedicated endpoint handles.

Selected connectors expose one handle per path segment. Dragging an interior
segment moves it along its normal. Dragging the first or last segment adds a new
leg while keeping both endpoints in their original cells, matching FigJam’s
connector model. The inspector exposes only an optional label, line color,
stroke width, ordering, duplication, and deletion—never rectangle geometry,
fill, opacity, corner, or HTML element controls.

### HTML elements

A rectangle starts as a neutral, nestable **Block**. Layout regions all use
this same default because their canvas behavior is identical. The HTML element
menu is reserved for choices that change visible behavior or exported content:

- **Content:** `h2`, `p`, `img`, and `video`.
- **Controls:** `button`, text `input`, `textarea`, `select`, range `input`, and
  `progress`.
- **Other:** `hr`.

The editor renders a recognizable low-fidelity version of the real element.
Export uses that element directly rather than a labeled generic wrapper. The
block label becomes visible content, placeholder text, or an accessible name as
appropriate. Only the default Block can contain nested blocks; changing it to a
native leaf element safely releases its children to the top level. The exported
artboard supplies the document’s `main` landmark.
Custom pen shapes and unions remain geometric blocks rather than pretending to
be non-rectangular form controls.

### Screens and panels

The canvas settings / screens panel and bottom tool tray can collapse. On smaller viewports they become drawers rather than permanently reducing the artboard.

The screen list supports activate, rename, create, duplicate, and delete. Deleting the only screen is disallowed; deleting another screen is undoable and activates the nearest remaining screen. A dirty document saves before switching screens.

The inspector keeps Canvas and Selection views one click apart. Selecting one
object opens its content, geometry, and appearance controls; selecting several
opens a purpose-built multi-selection summary and only shared actions. Canvas
size and grid controls remain available without clearing selection.

### Undo, redo, and save

Every committed user mutation is undoable: create, delete, move, resize, style, union, reorder, screen action, and grid transformation. Pointer previews and selection changes are not history entries.

`Command/Ctrl+Z` undoes; `Command/Ctrl+Shift+Z` and `Command/Ctrl+Y` redo. A new edit after undo clears redo. Coalesced drags and text edits each produce one history entry.

Project state autosaves locally after committed edits. The header reports `Saving…`, `Saved locally`, or `Couldn’t save`. A save failure never discards the in-memory document; retry and HTML export remain available.

## Keyboard and focus model

| Action | Shortcut |
| --- | --- |
| Select | `V` |
| Draw block | `B` |
| Text | `T` |
| Arrow | `A` |
| Pen | `P` |
| Cancel / select parent / clear selection | `Escape` |
| Duplicate | `Command/Ctrl+D` |
| Undo / redo | `Command/Ctrl+Z` / `Command/Ctrl+Shift+Z` |
| Delete | `Delete` or `Backspace` |
| Move one cell | Arrow keys |
| Resize one cell | `Shift` + arrow keys |
| Add/remove selection | `Shift` + click or `Shift` + `Space` |
| Cycle stacked objects | `Alt/Option` + click |
| Bring forward / send backward | `]` / `[` |
| Finish label | `Command/Ctrl+Enter` |
| Finish polygon or segmented arrow | `Enter` |

Tab order follows header, primary tools, canvas objects in paint order, contextual inspector, then screen/settings panel. Toolbars use roving tab index and arrow-key navigation. Moving focus to a canvas object announces its type, name/style, grid position, dimensions, and nesting level through a concise live region.

## HTML export contract

Export operates on the active screen and downloads one standalone UTF-8 `.html` file named from the sanitized screen name. It contains:

- `<!doctype html>`, language, charset, viewport, and descriptive title,
- the optional screen intent and a concise handoff contract in metadata,
- one `<main class="wf-screen">` with designed width/height and grid metadata,
- one semantic element per block, with stable IDs, type/style, grid coordinates, z-order, and optional accessible label in `data-*` attributes,
- nested block elements that reflect the parent-child tree,
- SVG paths for arrows,
- explicit vertex or occupied-cell metadata for union and polygon blocks,
- a small inline `<style>` that reproduces the layout responsively,
- no application chrome, scripts, external fonts, remote assets, tracking, or hidden project data.

The handoff contract makes the distinction explicit: hierarchy, element roles,
ordering, and relative geometry are authoritative; the wireframe's visual
styling is illustrative. A companion **Copy agent note** action produces a short
prompt that references the exported filename and repeats this distinction, so
the wireframe is not mistaken for a finished visual design.

The rendered screen preserves the designed aspect ratio and scales down to its container. Geometry should be expressed as percentages or CSS custom properties derived from integer grid coordinates, while the original integer coordinates remain inspectable in `data-grid-x`, `data-grid-y`, `data-grid-width`, and `data-grid-height`.

Rectangle geometry should remain readable without Inlay. Polygon/union rendering may use inline SVG or `clip-path`, but must also include source vertices/cells in data attributes. Nested children may use coordinates relative to their parent for rendering; their screen-relative integer coordinates must still be exported.

The grid is omitted by default because the file communicates layout. An **Include grid** export option may add a non-interactive background and metadata comment. Hidden/showing grid in the editor does not alter the export default.

Export is deterministic: identical screen state produces equivalent markup apart from a generated timestamp, if included. Escape all user text and attributes. The HTML must open directly from disk, survive filenames with punctuation or Unicode, and require no server.

## Prioritization

### P0 — the coherent first release

- Create, select, move, resize, duplicate, reorder, and delete grid-snapped blocks.
- Nesting and overlap behavior described above.
- Multiple screens: create, rename, duplicate, delete, switch.
- Artboard size, cell-size fidelity, generated grid dimensions, grid gap, and
  hide/show grid.
- Text labels, arrows, orthogonal pen blocks, color/opacity, native HTML block
  elements, and union.
- Undo/redo, keyboard basics, and visible active/save state.
- Local autosave and deterministic standalone HTML export.
- Screen intent and a copyable agent handoff note.
- Responsive application shell, keyboard operability, clear focus, and baseline WCAG 2.1 AA.

### P1 — strong fast follows

- Zoom-to-fit, controlled zoom, hand-pan, mini-map for very large grids.
- Import of Inlay-generated HTML and a native JSON project backup.
- Copy/paste across screens and multi-object align/distribute.
- Optional structure/layers disclosure for dense or deeply nested screens.
- Named palettes and reusable screen presets.
- Touch-specific resize affordances and long-press stacked selection.

### P2 — deliberately outside the artisan core

- Reusable components and design tokens.
- Interactive prototype links or transitions.
- Real-time collaboration, comments, accounts, and cloud sync.
- Production code generation for frameworks.
- Arbitrary vector editing, images/uploads, plugins, or a broad widget library.

## Accessibility requirements

- All functions available by pointer are also reachable by keyboard or numeric controls.
- Controls have programmatic names, states, and relationships; icon-only buttons have tooltips and accessible labels.
- Focus is always visible at 3:1 contrast and is never conveyed by color alone.
- Text and essential object boundaries meet WCAG AA contrast. Color swatches expose names/values and selected state.
- Minimum target size is 44 × 44 CSS px on touch layouts and at least 32 × 32 on precise-pointer desktop layouts.
- The app remains usable at 200% browser zoom without lost controls or two-dimensional page scrolling around fixed UI.
- Reduced-motion preference disables nonessential panel and selection animation.
- Canvas status announcements are concise and throttled; drag previews do not flood assistive technology.
- Errors appear next to the responsible control, receive appropriate live announcement, and do not disappear on a timer.
- Exported HTML has a meaningful document title, landmark, nested structure, and accessible text; decorative placeholder glyphs are hidden.

## Failure and edge-case checklist

- Pointer cancelled, released outside the browser, or lost mid-drag: revert the preview safely.
- Browser resize during a gesture: preserve the logical start point or cancel with an explanation.
- Minimum and maximum grid, gap, artboard, opacity, and text-length values are enforced.
- Fidelity reduction does not collapse an object to zero cells; collisions and rounding are previewed and undoable.
- Moving or resizing multiple selected objects respects artboard bounds as a group.
- Deep nesting cannot create a cycle; reparenting into a descendant is rejected.
- Stacked objects remain selectable without requiring pixel-perfect exposed edges.
- Union rejects disconnected, cross-parent, unsupported-hole, or non-block selections.
- Polygon rejects duplicate-only, collinear, self-intersecting, or unclosed geometry.
- Empty text is cleaned up; very long text and Unicode remain safe in persistence and export.
- Arrow endpoints remain valid after block deletion; attached endpoints become free anchors rather than deleting the arrow.
- Screen deletion, duplicate names, and deleting the last screen have explicit behavior.
- Local storage unavailable, corrupt, or full: recover to a valid empty project, preserve any usable state, and offer export.
- Refresh during an edit restores the last committed state, never a half-gesture.
- Export handles no blocks, hidden grid, nested blocks, overlaps, concave union, special characters, and very large grids.
- Repeated rapid undo/redo, screen switching, and tool switching do not desynchronize UI from model.
- Narrow viewport and browser zoom never strand a panel off-screen; drawers can always be closed.

## Success bar

A first-time user should be able to create a recognizable page layout, duplicate it, make a variation, hide the grid, and export working HTML without onboarding or documentation. The intended feel is “graph paper, index cards, and a good pen”—precise enough to trust, simple enough to stay in flow.
