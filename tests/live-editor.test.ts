import assert from "node:assert/strict";
import test from "node:test";

import {
  applySemanticBlockKind,
  blockIdsIntersectingRect,
  buildAgentHandoffNote,
  buildScreenHtml,
  duplicateBlocksWithinBounds,
  evaluateUnionReadiness,
  gridCellFromPosition,
  gridVertexFromPosition,
  isStoredProject,
  nudgeBlocksWithinGrid,
  normalizeProjectGrids,
  normalizeSpecializedPoints,
  resizeAnchorForBlock,
  resizeBlockByDeltaWithinParent,
  resizeBlockFromAnchorWithinParent,
  validateNumericDraft,
} from "../app/WireframeStudio";

const grid = {
  columns: 12,
  rows: 12,
  cellSize: 65,
  gap: 2,
  width: 780,
  height: 920,
  visible: true,
};

const block = (
  id: string,
  rect: { x: number; y: number; w: number; h: number },
  parentId?: string,
) => ({
  id,
  ...rect,
  tool: "block" as const,
  kind: "plain" as const,
  label: "",
  color: "#d9c6a5",
  borderColor: "#20201d",
  opacity: 28,
  borderWidth: 1,
  radius: 2,
  parentId,
});

test("numeric inspector drafts validate only complete in-range integers", () => {
  assert.deepEqual(validateNumericDraft("390", 280, 1920), {
    valid: true,
    value: 390,
  });
  assert.deepEqual(validateNumericDraft("", 280, 1920), {
    valid: false,
    message: "Whole number, 280–1920.",
  });
  for (const invalidDraft of ["39x", "1e3", "0x10", "39.5", "+390"]) {
    assert.deepEqual(validateNumericDraft(invalidDraft, 280, 1920), {
      valid: false,
      message: "Whole number, 280–1920.",
    });
  }
  assert.deepEqual(validateNumericDraft("200", 280, 1920), {
    valid: false,
    message: "Use 280–1920.",
  });
});

test("marquee selection includes every intersecting block without requiring containment", () => {
  const blocks = [
    block("inside", { x: 2, y: 2, w: 2, h: 2 }),
    block("edge", { x: 4, y: 3, w: 2, h: 2 }),
    block("outside", { x: 8, y: 8, w: 1, h: 1 }),
  ];
  assert.deepEqual(
    blockIdsIntersectingRect(blocks, { x: 1, y: 1, w: 4, h: 3 }),
    ["inside", "edge"],
  );
});

test("union readiness reports exact geometry and hierarchy blockers", () => {
  const screen = {
    id: "screen",
    name: "Union",
    grid,
    blocks: [
      block("a", { x: 1, y: 1, w: 2, h: 2 }),
      block("b", { x: 3, y: 1, w: 2, h: 2 }),
      block("far", { x: 8, y: 8, w: 1, h: 1 }),
      block("child", { x: 1, y: 1, w: 1, h: 1 }, "a"),
    ],
  };
  assert.deepEqual(
    evaluateUnionReadiness(screen, [screen.blocks[0], screen.blocks[1]]),
    { allowed: false, reason: "Nested children must be removed first" },
  );
  const leafScreen = { ...screen, blocks: screen.blocks.slice(0, 3) };
  assert.equal(
    evaluateUnionReadiness(leafScreen, leafScreen.blocks.slice(0, 2)).allowed,
    true,
  );
  assert.deepEqual(
    evaluateUnionReadiness(leafScreen, [leafScreen.blocks[0], leafScreen.blocks[2]]),
    { allowed: false, reason: "Blocks must touch or overlap" },
  );
});

test("nested nudge detaches predictably and remains persistable", () => {
  const screen = {
    id: "screen",
    name: "Nested",
    grid,
    blocks: [
      block("parent", { x: 2, y: 2, w: 4, h: 4 }),
      block("child", { x: 2, y: 3, w: 1, h: 1 }, "parent"),
    ],
  };
  const nudged = nudgeBlocksWithinGrid(screen, ["child"], -1, 0);
  const child = nudged.blocks.find((candidate) => candidate.id === "child");
  assert.equal(child?.x, 1);
  assert.equal(child?.parentId, undefined);
  assert.equal(
    isStoredProject({ activeScreenId: nudged.id, screens: [nudged] }),
    true,
  );
});

test("nested keyboard resize clamps to the parent and remains persistable", () => {
  const screen = {
    id: "screen",
    name: "Nested",
    grid,
    blocks: [
      block("parent", { x: 2, y: 2, w: 4, h: 4 }),
      block("child", { x: 4, y: 4, w: 1, h: 1 }, "parent"),
    ],
  };
  const resized = resizeBlockByDeltaWithinParent(
    screen,
    "child",
    20,
    20,
  );
  const child = resized.blocks.find((candidate) => candidate.id === "child");
  assert.deepEqual(
    child && { x: child.x, y: child.y, w: child.w, h: child.h },
    { x: 4, y: 4, w: 2, h: 2 },
  );
  assert.equal(
    isStoredProject({ activeScreenId: resized.id, screens: [resized] }),
    true,
  );
});

test("nested pointer resize clamps every dragged edge to the parent", () => {
  const screen = {
    id: "screen",
    name: "Nested",
    grid,
    blocks: [
      block("parent", { x: 2, y: 2, w: 4, h: 4 }),
      block("child", { x: 3, y: 3, w: 1, h: 1 }, "parent"),
    ],
  };
  const resized = resizeBlockFromAnchorWithinParent(
    screen,
    "child",
    { x: 3, y: 3, w: 1, h: 1 },
    "se",
    20,
    20,
  );
  const child = resized.blocks.find((candidate) => candidate.id === "child");
  assert.deepEqual(
    child && { x: child.x, y: child.y, w: child.w, h: child.h },
    { x: 3, y: 3, w: 3, h: 3 },
  );
  assert.equal(
    isStoredProject({ activeScreenId: resized.id, screens: [resized] }),
    true,
  );
  const resizedNorthWest = resizeBlockFromAnchorWithinParent(
    screen,
    "child",
    { x: 3, y: 3, w: 1, h: 1 },
    "nw",
    -20,
    -20,
  );
  const northWestChild = resizedNorthWest.blocks.find(
    (candidate) => candidate.id === "child",
  );
  assert.deepEqual(
    northWestChild && {
      x: northWestChild.x,
      y: northWestChild.y,
      w: northWestChild.w,
      h: northWestChild.h,
    },
    { x: 2, y: 2, w: 2, h: 2 },
  );
  assert.equal(
    isStoredProject({
      activeScreenId: resizedNorthWest.id,
      screens: [resizedNorthWest],
    }),
    true,
  );
});

test("nested duplication uses a shared valid offset inside its parent", () => {
  const screen = {
    id: "screen",
    name: "Nested",
    grid,
    blocks: [
      block("parent", { x: 2, y: 2, w: 4, h: 4 }),
      block("child", { x: 5, y: 5, w: 1, h: 1 }, "parent"),
    ],
  };
  let copyNumber = 0;
  const duplicated = duplicateBlocksWithinBounds(
    screen,
    ["child"],
    () => `copy-${copyNumber += 1}`,
  );
  const copy = duplicated.screen.blocks.find(
    (candidate) => candidate.id === duplicated.copiedIds[0],
  );
  assert.deepEqual(
    copy && { x: copy.x, y: copy.y, parentId: copy.parentId },
    { x: 4, y: 4, parentId: "parent" },
  );
  assert.equal(
    isStoredProject({
      activeScreenId: duplicated.screen.id,
      screens: [duplicated.screen],
    }),
    true,
  );
});

test("active drag snapping clamps cells while resize anchors retain outer vertices", () => {
  assert.deepEqual(
    gridCellFromPosition({ x: -3.5, y: 99 }, 12, 12),
    { x: 0, y: 11 },
  );
  assert.deepEqual(
    gridVertexFromPosition({ x: 12.4, y: 12.4 }, 12, 12),
    { x: 12, y: 12 },
  );
  assert.deepEqual(
    resizeAnchorForBlock({ x: 9, y: 8, w: 3, h: 4 }, "se"),
    { x: 12, y: 12 },
  );
});

test("the live persistence validator rejects malformed specialized geometry", () => {
  const malformed = {
    activeScreenId: "screen",
    screens: [
      {
        id: "screen",
        name: "Screen",
        grid,
        blocks: [
          {
            id: "arrow",
            x: 0,
            y: 0,
            w: 2,
            h: 2,
            tool: "arrow",
            kind: "plain",
            label: "Flow",
            color: "#20201d",
            borderColor: "#20201d",
            opacity: 100,
            borderWidth: 1,
            radius: 0,
            points: [null, null],
          },
        ],
      },
    ],
  };

  assert.equal(isStoredProject(malformed), false);

  const outOfBounds = structuredClone(malformed) as unknown as {
    screens: Array<{
      blocks: Array<{ points: Array<{ x: number; y: number }> }>;
    }>;
  };
  outOfBounds.screens[0].blocks[0].points = [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
  ];
  assert.equal(isStoredProject(outOfBounds), false);
});

test("legacy dense grids migrate atomically without losing edge content", () => {
  const legacy = {
    activeScreenId: "screen",
    screens: [
      {
        id: "screen",
        name: "Dense legacy screen",
        grid: {
          columns: 48,
          rows: 48,
          gap: 1,
          width: 240,
          height: 240,
          visible: true,
        },
        blocks: [
          {
            id: "edge",
            x: 47,
            y: 47,
            w: 1,
            h: 1,
            tool: "block" as const,
            kind: "plain" as const,
            label: "Edge",
            color: "#d9c6a5",
            borderColor: "#20201d",
            opacity: 28,
            borderWidth: 1,
            radius: 2,
          },
        ],
      },
    ],
  };
  assert.equal(isStoredProject(legacy), true);
  const migrated = normalizeProjectGrids(
    legacy as Parameters<typeof normalizeProjectGrids>[0],
  );
  assert.equal(migrated.screens[0].grid.cellSize, 24);
  assert.equal(migrated.screens[0].grid.columns, 10);
  assert.equal(migrated.screens[0].grid.rows, 10);
  const edge = migrated.screens[0].blocks[0];
  assert.ok(edge.x + edge.w <= 10);
  assert.ok(edge.y + edge.h <= 10);
  assert.equal(isStoredProject(migrated), true);
});

test("a user-authored Flow label survives legacy arrow-width repair", () => {
  const current = {
    activeScreenId: "screen",
    screens: [
      {
        id: "screen",
        name: "Current",
        grid,
        blocks: [
          {
            id: "arrow",
            x: 0,
            y: 0,
            w: 3,
            h: 2,
            tool: "arrow" as const,
            kind: "plain" as const,
            label: "Flow",
            color: "#2e2c28",
            borderColor: "#2e2c28",
            opacity: 100,
            borderWidth: 0,
            radius: 2,
            points: [
              { x: 0, y: 0 },
              { x: 2, y: 0 },
              { x: 2, y: 1 },
            ],
          },
        ],
      },
    ],
  };
  assert.equal(isStoredProject(current), true);
  const normalized = normalizeProjectGrids(current);
  assert.equal(normalized.screens[0].blocks[0].label, "Flow");
  assert.equal(normalized.screens[0].blocks[0].borderWidth, 1);
});

test("the live exporter preserves nested geometry, routed arrows, and escaped text", () => {
  const screen = {
    id: "screen",
    name: "Checkout <flow>",
    grid,
    blocks: [
      {
        id: "parent",
        x: 1,
        y: 1,
        w: 8,
        h: 8,
        tool: "block" as const,
        kind: "container" as const,
        label: "Frame",
        color: "#d9c6a5",
        borderColor: "#20201d",
        opacity: 28,
        borderWidth: 1,
        radius: 2,
      },
      {
        id: "route",
        parentId: "parent",
        x: 2,
        y: 2,
        w: 4,
        h: 3,
        tool: "arrow" as const,
        kind: "plain" as const,
        label: "Pay & finish",
        color: "#9b5d5d",
        borderColor: "#20201d",
        opacity: 100,
        borderWidth: 5,
        radius: 0,
        arrowStartAnchor: "top-left" as const,
        arrowEndAnchor: "bottom-right" as const,
        points: [
          { x: 0, y: 0 },
          { x: 3, y: 0 },
          { x: 3, y: 2 },
        ],
      },
    ],
  };

  const html = buildScreenHtml(screen);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /data-grid-parent="parent"/);
  assert.doesNotMatch(html, /data-arrow-(?:start|end)-anchor/);
  assert.match(
    html,
    /<polyline points="12\.5,16\.666[^"]+ 87\.5,83\.333/,
  );
  assert.match(html, /--fill:#9b5d5d/);
  assert.match(html, /--stroke-width:5px/);
  assert.match(
    html,
    /\.block--arrow svg polyline\{stroke-width:var\(--stroke-width\)\}/,
  );
  assert.match(html, /Pay &amp; finish/);
  assert.match(html, /Checkout &lt;flow&gt;/);
});

test("the live exporter uses square-cell pixel geometry with inset outlines", () => {
  const screen = {
    id: "screen",
    name: "Square geometry",
    grid,
    blocks: [
      {
        id: "block",
        x: 1,
        y: 1,
        w: 3,
        h: 2,
        tool: "block" as const,
        kind: "plain" as const,
        label: "Inset",
        color: "#d9c6a5",
        borderColor: "#20201d",
        opacity: 28,
        borderWidth: 1,
        radius: 2,
      },
    ],
  };

  const html = buildScreenHtml(screen);
  // 780 / 12 = 65px square cells, centered vertically in the 920px artboard.
  assert.match(
    html,
    /left:66px;top:136px;width:193px;height:128px/,
  );
  assert.match(html, /width:780px;height:920px/);
});

test("screen intent produces an agent-ready handoff without making wireframe styling authoritative", () => {
  const screen = {
    id: "handoff",
    name: "Checkout review",
    intent: 'Let a customer verify the order & place it without leaving the page.',
    grid,
    blocks: [block("summary", { x: 1, y: 1, w: 8, h: 5 })],
  };

  const html = buildScreenHtml(screen);
  assert.match(
    html,
    /meta name="description" content="Let a customer verify the order &amp; place it without leaving the page\."/,
  );
  assert.match(html, /meta name="inlay:handoff"/);
  assert.match(
    html,
    /data-screen-intent="Let a customer verify the order &amp; place it without leaving the page\."/,
  );
  const note = buildAgentHandoffNote(screen);
  assert.match(note, /attached checkout-review\.html/);
  assert.match(note, /Screen intent: Let a customer verify/);
  assert.match(note, /hierarchy, element roles, ordering, and relative geometry/);
  assert.match(note, /styling is illustrative, not the final visual design/);
});

test("stored projects accept bounded screen intent and reject malformed handoff context", () => {
  const baseProject = {
    activeScreenId: "screen",
    screens: [{ id: "screen", name: "Intent", intent: "A useful purpose", grid, blocks: [] }],
  };
  assert.equal(isStoredProject(baseProject), true);
  assert.equal(
    isStoredProject({
      ...baseProject,
      screens: [{ ...baseProject.screens[0], intent: "x".repeat(601) }],
    }),
    false,
  );
  assert.equal(
    isStoredProject({
      ...baseProject,
      screens: [{ ...baseProject.screens[0], intent: 42 }],
    }),
    false,
  );
});

test("block element choices export as native HTML instead of labeled sections", () => {
  const base = {
    y: 0,
    w: 1,
    h: 1,
    tool: "block" as const,
    label: "",
    color: "#d9c6a5",
    borderColor: "#20201d",
    opacity: 28,
    borderWidth: 1,
    radius: 2,
  };
  const screen = {
    id: "semantic",
    name: "Semantic elements",
    grid,
    blocks: [
      { ...base, id: "layout", x: 0, w: 4, h: 4, kind: "container" as const },
      {
        ...base,
        id: "button",
        parentId: "layout",
        x: 1,
        y: 1,
        w: 2,
        kind: "button" as const,
        label: "Save changes",
      },
      { ...base, id: "input", x: 4, kind: "input" as const, label: "Email" },
      { ...base, id: "textarea", x: 5, kind: "textarea" as const },
      { ...base, id: "select", x: 6, kind: "select" as const, label: "Country" },
      { ...base, id: "range", x: 7, kind: "slider" as const },
      { ...base, id: "progress", x: 8, kind: "progress" as const },
      { ...base, id: "image", x: 9, kind: "image" as const, label: "Portrait" },
      { ...base, id: "video", x: 10, kind: "video" as const },
      { ...base, id: "heading", x: 11, kind: "heading" as const, label: "Hello" },
    ],
  };

  const html = buildScreenHtml(screen);
  assert.match(html, /<div class="block block--block block--plain"/);
  assert.doesNotMatch(html, /element-tag/);
  assert.match(html, /<button type="button" class="block block--block block--button"/);
  assert.match(html, />Save changes<\/button>/);
  assert.match(html, /<input type="text" class="block block--block block--input"/);
  assert.match(html, /<textarea class="block block--block block--textarea"/);
  assert.match(html, /<select class="block block--block block--select"/);
  assert.match(html, /<input type="range"[^>]+block--slider/);
  assert.match(html, /<progress[^>]+block--progress/);
  assert.match(html, /<img[^>]+block--image/);
  assert.match(html, /<video[^>]+block--video/);
  assert.match(html, /<h2[^>]+block--heading[^>]*>Hello<\/h2>/);
  assert.match(html, /data-html-tag="button"/);
  assert.match(
    html,
    /block--slider[^>]+data-html-tag="input"[^>]+data-input-type="range"/,
  );
  assert.doesNotMatch(
    html,
    /<section class="block block--block block--button"/,
  );
});

test("legacy layout choices collapse into the default nestable block", () => {
  const base = {
    x: 0,
    y: 0,
    w: 8,
    h: 8,
    tool: "block" as const,
    label: "",
    color: "#d9c6a5",
    borderColor: "#20201d",
    opacity: 28,
    borderWidth: 1,
    radius: 2,
  };
  const project = {
    activeScreenId: "screen",
    screens: [
      {
        id: "screen",
        name: "Landmarks",
        grid,
        blocks: [
          { ...base, id: "nav", kind: "navigation" as const },
          {
            ...base,
            id: "section",
            parentId: "nav",
            x: 1,
            y: 1,
            w: 6,
            h: 6,
            kind: "container" as const,
          },
          {
            ...base,
            id: "main",
            parentId: "section",
            x: 2,
            y: 2,
            w: 4,
            h: 4,
            kind: "main" as const,
          },
        ],
      },
    ],
  };

  assert.equal(isStoredProject(project), true);
  const normalized = normalizeProjectGrids(project);
  assert.deepEqual(
    normalized.screens[0].blocks.map((block) => block.kind),
    ["plain", "plain", "plain"],
  );
  assert.equal(normalized.screens[0].blocks[1].parentId, "nav");
  assert.equal(normalized.screens[0].blocks[2].parentId, "section");
  const html = buildScreenHtml(project.screens[0]);
  assert.equal((html.match(/<main\b/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<(?:nav|section|article|header|aside|footer)\b/);
});

test("changing the default block into a leaf releases its children", () => {
  const base = {
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    tool: "block" as const,
    kind: "plain" as const,
    label: "",
    color: "#d9c6a5",
    borderColor: "#20201d",
    opacity: 28,
    borderWidth: 1,
    radius: 2,
  };
  const changed = applySemanticBlockKind(
    [
      { ...base, id: "parent" },
      {
        ...base,
        id: "child",
        parentId: "parent",
        x: 1,
        y: 1,
        w: 2,
        h: 2,
      },
    ],
    ["parent"],
    "button",
  );
  assert.equal(changed[0].kind, "button");
  assert.equal(changed[1].parentId, undefined);
});

test("semantic leaf migration releases children to the top level", () => {
  const project = {
    activeScreenId: "screen",
    screens: [
      {
        id: "screen",
        name: "Legacy nesting",
        grid,
        blocks: [
          {
            id: "button",
            x: 0,
            y: 0,
            w: 4,
            h: 4,
            tool: "block" as const,
            kind: "button" as const,
            label: "Action",
            color: "#d9c6a5",
            borderColor: "#20201d",
            opacity: 28,
            borderWidth: 1,
            radius: 2,
          },
          {
            id: "child",
            parentId: "button",
            x: 1,
            y: 1,
            w: 1,
            h: 1,
            tool: "block" as const,
            kind: "plain" as const,
            label: "",
            color: "#d9c6a5",
            borderColor: "#20201d",
            opacity: 28,
            borderWidth: 1,
            radius: 2,
          },
        ],
      },
    ],
  };

  assert.equal(isStoredProject(project), true);
  const normalized = normalizeProjectGrids(project);
  assert.equal(normalized.screens[0].blocks[1].parentId, undefined);
  assert.equal(isStoredProject(normalized), true);
});

test("orthogonal pen blocks export occupied cells with normal block styling", () => {
  const screen = {
    id: "screen",
    name: "Custom block",
    grid,
    blocks: [
      {
        id: "pen",
        x: 2,
        y: 3,
        w: 3,
        h: 3,
        tool: "pen" as const,
        kind: "plain" as const,
        label: "Sidebar shape",
        color: "#d9c6a5",
        borderColor: "#20201d",
        opacity: 28,
        borderWidth: 2,
        radius: 6,
        pointSpace: "vertices" as const,
        unionCells: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 2, y: 0 },
          { x: 0, y: 1 },
          { x: 0, y: 2 },
        ],
      },
    ],
  };

  const html = buildScreenHtml(screen);
  assert.match(html, /class="block block--pen block--plain"/);
  assert.match(html, /data-grid-cells="0,0 1,0 2,0 0,1 0,2"/);
  assert.equal((html.match(/<i style=/g) ?? []).length, 5);
  assert.match(html, /border-top-left-radius:var\(--radius\)/);
  assert.match(html, /Sidebar shape/);
});

test("fidelity normalization preserves visible specialized geometry", () => {
  const pen = normalizeSpecializedPoints(
    "pen",
    [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    2,
    2,
  );
  const arrow = normalizeSpecializedPoints(
    "arrow",
    [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    2,
    2,
  );

  assert.deepEqual(pen, [
    { x: 0, y: 1 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ]);
  assert.notDeepEqual(arrow?.[0], arrow?.[arrow.length - 1]);
});
