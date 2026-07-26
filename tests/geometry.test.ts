import assert from "node:assert/strict";
import test from "node:test";

import {
  cellAnchorToHalfGrid,
  deriveUnionBoundaryRuns,
  extendOrthogonalPath,
  gridCountsForCellSize,
  insetRectGeometry,
  insetRectStyle,
  isOrthogonalPath,
  moveArrowEndpoint,
  moveArrowSegment,
  moveArrowSegmentWithBend,
  normalizeCells,
  pixelToHalfGrid,
  reframePath,
  remapGridVertex,
  remapHalfGridPath,
  rasterizeOrthogonalPolygon,
  resizeUnionBoundary,
  simplifyOrthogonalPath,
  simplifyPolygon,
  squareGridMetrics,
  unionCellsContainHole,
  validatePolygon,
  type GridCell,
} from "../app/lib/geometry";

test("squareGridMetrics always produces square cells and centers the grid", () => {
  const metrics = squareGridMetrics(390, 844, 12, 16);
  assert.equal(metrics.cellSize, 32.5);
  assert.equal(metrics.gridWidth, 390);
  assert.equal(metrics.gridHeight, 520);
  assert.equal(metrics.offsetX, 0);
  assert.equal(metrics.offsetY, 162);
  assert.equal(metrics.gridWidth / metrics.columns, metrics.cellSize);
  assert.equal(metrics.gridHeight / metrics.rows, metrics.cellSize);
});

test("cell-size grids generate the maximum complete square-cell count", () => {
  assert.deepEqual(gridCountsForCellSize(390, 844, 48), {
    columns: 8,
    rows: 17,
    cellSize: 48,
  });
  const metrics = squareGridMetrics(390, 844, 8, 17, 48);
  assert.equal(metrics.cellSize, 48);
  assert.equal(metrics.gridWidth, 384);
  assert.equal(metrics.gridHeight, 816);
  assert.equal(metrics.offsetX, 3);
  assert.equal(metrics.offsetY, 14);
});

test("inset rectangle geometry keeps outlines inside occupied cells", () => {
  const metrics = squareGridMetrics(400, 300, 4, 3);
  const rect = { x: 1, y: 1, width: 2, height: 1 };
  assert.deepEqual(insetRectGeometry(rect, metrics, 8), {
    x: 104,
    y: 104,
    width: 192,
    height: 92,
  });
  assert.deepEqual(insetRectStyle(rect, metrics, 8), {
    left: "104px",
    top: "104px",
    width: "192px",
    height: "92px",
  });
  assert.deepEqual(insetRectGeometry(rect, metrics, 0), {
    x: 100,
    y: 100,
    width: 200,
    height: 100,
  });
});

test("deriveUnionBoundaryRuns returns maximal exposed runs for a concave union", () => {
  const cells = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ];
  assert.deepEqual(
    deriveUnionBoundaryRuns(cells).map((run) => run.id),
    [
      "n:0:0:2",
      "e:1:1:2",
      "e:2:0:1",
      "s:1:1:2",
      "s:2:0:1",
      "w:0:0:2",
    ],
  );
});

test("resizeUnionBoundary grows, trims, validates bounds, and normalizes", () => {
  const square = [
    { x: 4, y: 4 },
    { x: 5, y: 4 },
    { x: 4, y: 5 },
    { x: 5, y: 5 },
  ];
  const north = deriveUnionBoundaryRuns(square).find(
    (run) => run.id === "n:4:4:6",
  );
  assert.ok(north);
  const grown = resizeUnionBoundary(square, north, 1, {
    maxX: 10,
    maxY: 10,
  });
  assert.equal(grown.ok, true);
  if (grown.ok) {
    assert.deepEqual(grown.frame, { x: 4, y: 3, width: 2, height: 3 });
    assert.equal(grown.absoluteCells.length, 6);
    assert.deepEqual(grown.relativeCells[0], { x: 0, y: 0 });
  }

  const outOfBounds = resizeUnionBoundary(square, north, 5, {
    maxX: 10,
    maxY: 10,
  });
  assert.deepEqual(
    { ok: outOfBounds.ok, reason: outOfBounds.ok ? undefined : outOfBounds.reason },
    { ok: false, reason: "out-of-bounds" },
  );

  const south = deriveUnionBoundaryRuns(square).find(
    (run) => run.id === "s:6:4:6",
  );
  assert.ok(south);
  const trimmed = resizeUnionBoundary(square, south, -1);
  assert.equal(trimmed.ok, true);
  if (trimmed.ok) {
    assert.deepEqual(trimmed.absoluteCells, [
      { x: 4, y: 4 },
      { x: 5, y: 4 },
    ]);
  }
});

test("resizeUnionBoundary rejects a trim that disconnects a compound", () => {
  const dumbbell: GridCell[] = [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 1 },
    { x: 4, y: 0 },
    { x: 4, y: 1 },
  ];
  const bridge = deriveUnionBoundaryRuns(dumbbell).find(
    (run) => run.id === "s:1:2:3",
  );
  assert.ok(bridge);
  const result = resizeUnionBoundary(dumbbell, bridge, -1);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "disconnected");
});

test("union normalization and hole detection work with absolute coordinates", () => {
  assert.deepEqual(
    normalizeCells([
      { x: 6, y: 8 },
      { x: 5, y: 8 },
    ]),
    {
      absoluteCells: [
        { x: 5, y: 8 },
        { x: 6, y: 8 },
      ],
      relativeCells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      frame: { x: 5, y: 8, width: 2, height: 1 },
    },
  );
  const ring = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 0, y: 1 },
    { x: 2, y: 1 },
    { x: 0, y: 2 },
    { x: 1, y: 2 },
    { x: 2, y: 2 },
  ];
  assert.equal(unionCellsContainHole(ring), true);
});

test("reframePath converts absolute path points to a local frame", () => {
  assert.deepEqual(
    reframePath([
      { x: 3, y: 4 },
      { x: 6, y: 4 },
      { x: 6, y: 8 },
    ]),
    {
      frame: { x: 3, y: 4, width: 4, height: 5 },
      points: [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 4 },
      ],
    },
  );
});

test("half-cell helpers represent all nine anchors and snap pixels", () => {
  assert.deepEqual(
    cellAnchorToHalfGrid({ x: 2, y: 3 }, "bottom-right"),
    { x2: 6, y2: 8 },
  );
  const metrics = squareGridMetrics(400, 300, 4, 3);
  assert.deepEqual(pixelToHalfGrid({ x: 154, y: 247 }, metrics), {
    x2: 3,
    y2: 5,
  });
});

test("arrow endpoint and segment movement preserves orthogonal routes", () => {
  const route = [
    { x2: 0, y2: 0 },
    { x2: 4, y2: 0 },
    { x2: 4, y2: 6 },
  ];
  const movedStart = moveArrowEndpoint(route, "start", { x2: 0, y2: 2 });
  assert.deepEqual(movedStart, [
    { x2: 0, y2: 2 },
    { x2: 4, y2: 2 },
    { x2: 4, y2: 6 },
  ]);
  const movedEnd = moveArrowEndpoint(route, "end", { x2: 6, y2: 6 });
  assert.deepEqual(movedEnd, [
    { x2: 0, y2: 0 },
    { x2: 6, y2: 0 },
    { x2: 6, y2: 6 },
  ]);
  const movedSegment = moveArrowSegment(route, 1, 2);
  assert.deepEqual(movedSegment, [
    { x2: 0, y2: 0 },
    { x2: 6, y2: 0 },
    { x2: 6, y2: 6 },
  ]);
  assert.equal(isOrthogonalPath(movedSegment), true);
});

test("dragging an arrow end segment adds bends without moving endpoints", () => {
  const straight = [
    { x2: 1, y2: 1 },
    { x2: 9, y2: 1 },
  ];
  const bent = moveArrowSegmentWithBend(straight, 0, 4);
  assert.deepEqual(bent, [
    { x2: 1, y2: 1 },
    { x2: 1, y2: 5 },
    { x2: 9, y2: 5 },
    { x2: 9, y2: 1 },
  ]);
  assert.deepEqual(bent[0], straight[0]);
  assert.deepEqual(bent[bent.length - 1], straight[1]);

  const elbow = [
    { x2: 1, y2: 1 },
    { x2: 7, y2: 1 },
    { x2: 7, y2: 9 },
  ];
  const rerouted = moveArrowSegmentWithBend(elbow, 0, 2);
  assert.deepEqual(rerouted, [
    { x2: 1, y2: 1 },
    { x2: 1, y2: 3 },
    { x2: 7, y2: 3 },
    { x2: 7, y2: 9 },
  ]);
  assert.deepEqual(rerouted[0], elbow[0]);
  assert.deepEqual(rerouted[rerouted.length - 1], elbow[2]);
});

test("orthogonal path simplification removes duplicates and collinear nodes", () => {
  assert.deepEqual(
    simplifyOrthogonalPath([
      { x2: 0, y2: 0 },
      { x2: 2, y2: 0 },
      { x2: 2, y2: 0 },
      { x2: 4, y2: 0 },
      { x2: 4, y2: 4 },
    ]),
    [
      { x2: 0, y2: 0 },
      { x2: 4, y2: 0 },
      { x2: 4, y2: 4 },
    ],
  );
});

test("polygon helpers simplify valid outlines and reject crossing paths", () => {
  assert.deepEqual(
    simplifyPolygon([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
      { x: 0, y: 0 },
    ]),
    [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ],
  );
  const valid = validatePolygon([
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 2 },
    { x: 0, y: 2 },
  ]);
  assert.equal(valid.valid, true);
  if (valid.valid) assert.equal(valid.area, 4);

  const crossing = validatePolygon([
    { x: 0, y: 0 },
    { x: 2, y: 2 },
    { x: 0, y: 2 },
    { x: 2, y: 0 },
  ]);
  assert.equal(crossing.valid, false);
  if (!crossing.valid) assert.equal(crossing.reason, "self-intersection");
});

test("pen drafts insert right-angle elbows and rasterize into square cells", () => {
  const draft = extendOrthogonalPath(
    [
      { x: 1, y: 1 },
      { x: 5, y: 1 },
    ],
    { x: 3, y: 4 },
  );
  assert.deepEqual(draft, [
    { x: 1, y: 1 },
    { x: 5, y: 1 },
    { x: 5, y: 4 },
    { x: 3, y: 4 },
  ]);
  const cells = rasterizeOrthogonalPolygon([
    { x: 0, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 1 },
    { x: 1, y: 1 },
    { x: 1, y: 3 },
    { x: 0, y: 3 },
  ]);
  assert.deepEqual(cells, [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: 2 },
  ]);
});

test("grid fidelity remaps vertices and absolute half-cell arrow paths", () => {
  const remap = {
    fromColumns: 12,
    fromRows: 8,
    toColumns: 6,
    toRows: 4,
  };
  assert.deepEqual(remapGridVertex({ x: 6, y: 4 }, remap), {
    x: 3,
    y: 2,
  });
  const route = remapHalfGridPath(
    [
      { x2: 0, y2: 0 },
      { x2: 12, y2: 0 },
      { x2: 12, y2: 8 },
    ],
    remap,
  );
  assert.deepEqual(route, [
    { x2: 0, y2: 0 },
    { x2: 6, y2: 0 },
    { x2: 6, y2: 4 },
  ]);
  assert.equal(isOrthogonalPath(route), true);
});
