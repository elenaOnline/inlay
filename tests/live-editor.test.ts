import assert from "node:assert/strict";
import test from "node:test";

import {
  buildScreenHtml,
  isStoredProject,
  normalizeProjectGrids,
  normalizeSpecializedPoints,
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
