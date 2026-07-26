import assert from "node:assert/strict";
import test from "node:test";

import {
  applySemanticBlockKind,
  buildScreenHtml,
  isStoredProject,
  normalizeProjectGrids,
  normalizeSpecializedPoints,
  semanticSubtreeNestingAllowed,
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

test("a user-authored Flow arrow label survives current-schema reload", () => {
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
            borderWidth: 1,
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
  const normalized = normalizeProjectGrids(current);
  assert.equal(normalized.screens[0].blocks[0].label, "Flow");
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
        borderWidth: 1,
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
  assert.match(html, /<section class="block block--block block--container"/);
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

test("semantic hierarchy guarantees one valid main landmark", () => {
  const base = {
    x: 0,
    y: 0,
    w: 4,
    h: 4,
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
          { ...base, id: "nav", w: 8, h: 8, kind: "navigation" as const },
          {
            ...base,
            id: "first-main",
            parentId: "nav",
            x: 1,
            y: 1,
            kind: "main" as const,
          },
          {
            ...base,
            id: "second-main",
            x: 8,
            kind: "main" as const,
          },
        ],
      },
    ],
  };

  assert.equal(isStoredProject(project), true);
  const normalized = normalizeProjectGrids(project);
  const firstMain = normalized.screens[0].blocks.find(
    (block) => block.id === "first-main",
  );
  const secondMain = normalized.screens[0].blocks.find(
    (block) => block.id === "second-main",
  );
  assert.equal(firstMain?.kind, "main");
  assert.equal(firstMain?.parentId, undefined);
  assert.equal(secondMain?.kind, "plain");

  const html = buildScreenHtml(project.screens[0]);
  assert.equal((html.match(/<main\b/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<nav[^>]*>\s*<main/);

  const withoutAuthoredMain = buildScreenHtml({
    ...project.screens[0],
    blocks: [{ ...base, id: "only-div", kind: "plain" as const }],
  });
  assert.match(withoutAuthoredMain, /<main class="wireframe"/);
});

test("semantic transformations prefer the chosen main and inspect full ancestry", () => {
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
      { ...base, id: "existing", kind: "main" as const },
      { ...base, id: "chosen", x: 1, y: 1, w: 2, h: 2 },
    ],
    ["chosen"],
    "chosen",
    "main",
  );
  assert.equal(changed.find((block) => block.id === "existing")?.kind, "plain");
  assert.equal(changed.find((block) => block.id === "chosen")?.kind, "main");

  const project = {
    activeScreenId: "screen",
    screens: [
      {
        id: "screen",
        name: "Ancestor rules",
        grid,
        blocks: [
          { ...base, id: "header", w: 8, h: 8, kind: "header" as const },
          {
            ...base,
            id: "wrapper",
            parentId: "header",
            x: 1,
            y: 1,
            w: 6,
            h: 6,
          },
          {
            ...base,
            id: "footer",
            parentId: "wrapper",
            x: 2,
            y: 2,
            w: 4,
            h: 4,
            kind: "footer" as const,
          },
        ],
      },
    ],
  };
  assert.equal(isStoredProject(project), true);
  const [header, wrapper] = project.screens[0].blocks;
  assert.equal(
    semanticSubtreeNestingAllowed(
      header,
      wrapper,
      project.screens[0].blocks,
    ),
    false,
  );
  const normalized = normalizeProjectGrids(project);
  assert.equal(
    normalized.screens[0].blocks.find((block) => block.id === "footer")
      ?.parentId,
    undefined,
  );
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
