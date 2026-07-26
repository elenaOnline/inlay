/**
 * Framework-independent geometry primitives for Gridcraft.
 *
 * Coordinates are immutable and grid-relative. Rectangle and union geometry
 * uses whole cells, polygon vertices use grid-line points, and arrows use
 * half-cell integers so all nine cell anchors are represented without floats.
 */

export interface GridPoint {
  x: number;
  y: number;
}

export type GridCell = GridPoint;
export type GridVertex = GridPoint;

export interface HalfGridPoint {
  /** Horizontal coordinate in half-cell units. */
  x2: number;
  /** Vertical coordinate in half-cell units. */
  y2: number;
}

export interface GridRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SquareGridMetrics {
  artboardWidth: number;
  artboardHeight: number;
  columns: number;
  rows: number;
  cellSize: number;
  gridWidth: number;
  gridHeight: number;
  offsetX: number;
  offsetY: number;
}

export interface InsetRectStyle {
  left: string;
  top: string;
  width: string;
  height: string;
}

export type BoundarySide = "n" | "e" | "s" | "w";

export interface UnionBoundaryRun {
  id: string;
  side: BoundarySide;
  axis: "horizontal" | "vertical";
  /** Fixed grid-line coordinate. */
  line: number;
  /** Inclusive coordinate along the run's tangent. */
  start: number;
  /** Exclusive coordinate along the run's tangent. */
  end: number;
}

export interface CellBounds {
  minX?: number;
  minY?: number;
  /** Exclusive upper bound. */
  maxX: number;
  /** Exclusive upper bound. */
  maxY: number;
}

export interface NormalizedCells {
  absoluteCells: GridCell[];
  relativeCells: GridCell[];
  frame: GridRect;
}

export type UnionResizeFailure =
  | "invalid-run"
  | "out-of-bounds"
  | "empty"
  | "disconnected"
  | "contains-hole";

export type UnionResizeResult =
  | ({ ok: true } & NormalizedCells)
  | {
      ok: false;
      reason: UnionResizeFailure;
      cells: GridCell[];
    };

export interface ReframedPath<TPoint> {
  frame: GridRect;
  points: TPoint[];
}

export type CellAnchor =
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "center"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right";

export type PolygonInvalidReason =
  | "too-few-points"
  | "duplicate-vertex"
  | "zero-area"
  | "self-intersection";

export type PolygonValidation =
  | { valid: true; vertices: GridVertex[]; area: number }
  | {
      valid: false;
      vertices: GridVertex[];
      reason: PolygonInvalidReason;
    };

export interface GridRemap {
  fromColumns: number;
  fromRows: number;
  toColumns: number;
  toRows: number;
}

const SIDE_ORDER: readonly BoundarySide[] = ["n", "e", "s", "w"];

function finitePositive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number`);
  }
  return value;
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return value;
}

function integer(value: number, label: string): number {
  if (!Number.isInteger(value)) {
    throw new RangeError(`${label} must be an integer`);
  }
  return value;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function pointKey(point: GridPoint): string {
  return `${point.x}:${point.y}`;
}

function parsePointKey(key: string): GridPoint {
  const [x, y] = key.split(":").map(Number);
  return { x, y };
}

function sortCells(cells: readonly GridCell[]): GridCell[] {
  return [...cells].sort((a, b) => a.y - b.y || a.x - b.x);
}

function uniqueCells(cells: readonly GridCell[]): GridCell[] {
  return sortCells(
    [...new Map(cells.map((cell) => [pointKey(cell), { ...cell }])).values()],
  );
}

/** Fits a square-cell grid inside an artboard and centers any leftover space. */
export function squareGridMetrics(
  width: number,
  height: number,
  columns: number,
  rows: number,
  cellSizeLimit = Number.POSITIVE_INFINITY,
): SquareGridMetrics {
  const artboardWidth = finitePositive(width, "width");
  const artboardHeight = finitePositive(height, "height");
  const safeColumns = positiveInteger(columns, "columns");
  const safeRows = positiveInteger(rows, "rows");
  const safeCellSizeLimit =
    cellSizeLimit === Number.POSITIVE_INFINITY
      ? cellSizeLimit
      : finitePositive(cellSizeLimit, "cellSizeLimit");
  const cellSize = Math.min(
    artboardWidth / safeColumns,
    artboardHeight / safeRows,
    safeCellSizeLimit,
  );
  const gridWidth = cellSize * safeColumns;
  const gridHeight = cellSize * safeRows;
  return {
    artboardWidth,
    artboardHeight,
    columns: safeColumns,
    rows: safeRows,
    cellSize,
    gridWidth,
    gridHeight,
    offsetX: (artboardWidth - gridWidth) / 2,
    offsetY: (artboardHeight - gridHeight) / 2,
  };
}

/** Returns the maximum whole square-cell grid that fits at a chosen cell size. */
export function gridCountsForCellSize(
  width: number,
  height: number,
  cellSize: number,
): { columns: number; rows: number; cellSize: number } {
  const artboardWidth = finitePositive(width, "width");
  const artboardHeight = finitePositive(height, "height");
  const safeCellSize = finitePositive(cellSize, "cellSize");
  return {
    columns: Math.max(1, Math.floor(artboardWidth / safeCellSize)),
    rows: Math.max(1, Math.floor(artboardHeight / safeCellSize)),
    cellSize: safeCellSize,
  };
}

/**
 * Returns an authored rectangle inset by half the visual cell gap on every
 * exterior side. CSS borders therefore remain inside the occupied cells.
 */
export function insetRectGeometry(
  rect: GridRect,
  metrics: SquareGridMetrics,
  gap: number,
): PixelRect {
  integer(rect.x, "rect.x");
  integer(rect.y, "rect.y");
  positiveInteger(rect.width, "rect.width");
  positiveInteger(rect.height, "rect.height");
  if (
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.width > metrics.columns ||
    rect.y + rect.height > metrics.rows
  ) {
    throw new RangeError("rectangle must fit inside the grid");
  }
  const safeGap = clamp(
    Number.isFinite(gap) ? gap : 0,
    0,
    Math.max(0, metrics.cellSize - Number.EPSILON),
  );
  const inset = safeGap / 2;
  return {
    x: metrics.offsetX + rect.x * metrics.cellSize + inset,
    y: metrics.offsetY + rect.y * metrics.cellSize + inset,
    width: rect.width * metrics.cellSize - safeGap,
    height: rect.height * metrics.cellSize - safeGap,
  };
}

/** CSS-ready form of insetRectGeometry. */
export function insetRectStyle(
  rect: GridRect,
  metrics: SquareGridMetrics,
  gap: number,
): InsetRectStyle {
  const geometry = insetRectGeometry(rect, metrics, gap);
  return {
    left: `${geometry.x}px`,
    top: `${geometry.y}px`,
    width: `${geometry.width}px`,
    height: `${geometry.height}px`,
  };
}

/**
 * Finds maximal exposed horizontal and vertical boundary runs for a union.
 * Cell coordinates may be absolute or relative; only their relationships
 * matter.
 */
export function deriveUnionBoundaryRuns(
  inputCells: readonly GridCell[],
): UnionBoundaryRun[] {
  const cells = uniqueCells(inputCells);
  const occupied = new Set(cells.map(pointKey));
  const units: Array<{
    side: BoundarySide;
    line: number;
    tangent: number;
  }> = [];

  for (const cell of cells) {
    if (!occupied.has(`${cell.x}:${cell.y - 1}`)) {
      units.push({ side: "n", line: cell.y, tangent: cell.x });
    }
    if (!occupied.has(`${cell.x + 1}:${cell.y}`)) {
      units.push({ side: "e", line: cell.x + 1, tangent: cell.y });
    }
    if (!occupied.has(`${cell.x}:${cell.y + 1}`)) {
      units.push({ side: "s", line: cell.y + 1, tangent: cell.x });
    }
    if (!occupied.has(`${cell.x - 1}:${cell.y}`)) {
      units.push({ side: "w", line: cell.x, tangent: cell.y });
    }
  }

  const grouped = new Map<string, number[]>();
  for (const unit of units) {
    const key = `${unit.side}:${unit.line}`;
    grouped.set(key, [...(grouped.get(key) ?? []), unit.tangent]);
  }

  const runs: UnionBoundaryRun[] = [];
  for (const [key, tangents] of grouped) {
    const [side, lineText] = key.split(":") as [BoundarySide, string];
    const sorted = [...new Set(tangents)].sort((a, b) => a - b);
    let start = sorted[0];
    let previous = sorted[0];
    const pushRun = (end: number) => {
      const line = Number(lineText);
      runs.push({
        id: `${side}:${line}:${start}:${end}`,
        side,
        axis: side === "n" || side === "s" ? "horizontal" : "vertical",
        line,
        start,
        end,
      });
    };
    for (const tangent of sorted.slice(1)) {
      if (tangent !== previous + 1) {
        pushRun(previous + 1);
        start = tangent;
      }
      previous = tangent;
    }
    pushRun(previous + 1);
  }

  return runs.sort(
    (a, b) =>
      SIDE_ORDER.indexOf(a.side) - SIDE_ORDER.indexOf(b.side) ||
      a.line - b.line ||
      a.start - b.start ||
      a.end - b.end,
  );
}

/** Produces a stable bounding frame and both absolute and frame-relative cells. */
export function normalizeCells(
  inputCells: readonly GridCell[],
): NormalizedCells {
  const absoluteCells = uniqueCells(inputCells);
  if (!absoluteCells.length) {
    throw new RangeError("at least one occupied cell is required");
  }
  const minX = Math.min(...absoluteCells.map((cell) => cell.x));
  const minY = Math.min(...absoluteCells.map((cell) => cell.y));
  const maxX = Math.max(...absoluteCells.map((cell) => cell.x));
  const maxY = Math.max(...absoluteCells.map((cell) => cell.y));
  return {
    absoluteCells,
    relativeCells: absoluteCells.map((cell) => ({
      x: cell.x - minX,
      y: cell.y - minY,
    })),
    frame: {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    },
  };
}

export function unionCellsAreConnected(
  inputCells: readonly GridCell[],
): boolean {
  const cells = uniqueCells(inputCells);
  if (!cells.length) return false;
  const occupied = new Set(cells.map(pointKey));
  const visited = new Set<string>();
  const queue = [pointKey(cells[0])];
  while (queue.length) {
    const current = queue.shift() as string;
    if (visited.has(current)) continue;
    visited.add(current);
    const { x, y } = parsePointKey(current);
    for (const neighbor of [
      `${x - 1}:${y}`,
      `${x + 1}:${y}`,
      `${x}:${y - 1}`,
      `${x}:${y + 1}`,
    ]) {
      if (occupied.has(neighbor) && !visited.has(neighbor)) {
        queue.push(neighbor);
      }
    }
  }
  return visited.size === occupied.size;
}

export function unionCellsContainHole(
  inputCells: readonly GridCell[],
): boolean {
  const cells = uniqueCells(inputCells);
  if (!cells.length) return false;
  const occupied = new Set(cells.map(pointKey));
  const frame = normalizeCells(cells).frame;
  const minX = frame.x - 1;
  const minY = frame.y - 1;
  const maxX = frame.x + frame.width;
  const maxY = frame.y + frame.height;
  const exterior = new Set<string>();
  const queue = [`${minX}:${minY}`];

  while (queue.length) {
    const current = queue.shift() as string;
    if (exterior.has(current) || occupied.has(current)) continue;
    const { x, y } = parsePointKey(current);
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    exterior.add(current);
    queue.push(
      `${x - 1}:${y}`,
      `${x + 1}:${y}`,
      `${x}:${y - 1}`,
      `${x}:${y + 1}`,
    );
  }

  for (let y = frame.y; y < frame.y + frame.height; y += 1) {
    for (let x = frame.x; x < frame.x + frame.width; x += 1) {
      const key = `${x}:${y}`;
      if (!occupied.has(key) && !exterior.has(key)) return true;
    }
  }
  return false;
}

/**
 * Moves one union boundary run by whole cells along its outward normal.
 * Positive delta grows outward; negative delta trims inward.
 */
export function resizeUnionBoundary(
  inputCells: readonly GridCell[],
  run: UnionBoundaryRun,
  delta: number,
  bounds?: CellBounds,
): UnionResizeResult {
  integer(delta, "delta");
  const original = uniqueCells(inputCells);
  const matchingRun = deriveUnionBoundaryRuns(original).find(
    (candidate) => candidate.id === run.id,
  );
  if (!matchingRun) {
    return { ok: false, reason: "invalid-run", cells: original };
  }
  if (delta === 0) return { ok: true, ...normalizeCells(original) };

  const occupied = new Set(original.map(pointKey));
  const distance = Math.abs(delta);
  const grow = delta > 0;
  for (let layer = 0; layer < distance; layer += 1) {
    for (let tangent = run.start; tangent < run.end; tangent += 1) {
      let x: number;
      let y: number;
      if (run.side === "n") {
        x = tangent;
        y = grow ? run.line - layer - 1 : run.line + layer;
      } else if (run.side === "s") {
        x = tangent;
        y = grow ? run.line + layer : run.line - layer - 1;
      } else if (run.side === "w") {
        x = grow ? run.line - layer - 1 : run.line + layer;
        y = tangent;
      } else {
        x = grow ? run.line + layer : run.line - layer - 1;
        y = tangent;
      }
      const key = `${x}:${y}`;
      if (grow) occupied.add(key);
      else occupied.delete(key);
    }
  }

  const candidate = sortCells([...occupied].map(parsePointKey));
  if (!candidate.length) {
    return { ok: false, reason: "empty", cells: original };
  }
  if (bounds) {
    const minX = bounds.minX ?? 0;
    const minY = bounds.minY ?? 0;
    if (
      candidate.some(
        (cell) =>
          cell.x < minX ||
          cell.y < minY ||
          cell.x >= bounds.maxX ||
          cell.y >= bounds.maxY,
      )
    ) {
      return { ok: false, reason: "out-of-bounds", cells: original };
    }
  }
  if (!unionCellsAreConnected(candidate)) {
    return { ok: false, reason: "disconnected", cells: original };
  }
  if (unionCellsContainHole(candidate)) {
    return { ok: false, reason: "contains-hole", cells: original };
  }
  return { ok: true, ...normalizeCells(candidate) };
}

/** Converts an absolute whole-cell path into a frame-relative path. */
export function reframePath(
  inputPoints: readonly GridPoint[],
): ReframedPath<GridPoint> {
  if (!inputPoints.length) {
    throw new RangeError("path must contain at least one point");
  }
  const minX = Math.min(...inputPoints.map((point) => point.x));
  const minY = Math.min(...inputPoints.map((point) => point.y));
  const maxX = Math.max(...inputPoints.map((point) => point.x));
  const maxY = Math.max(...inputPoints.map((point) => point.y));
  return {
    frame: {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    },
    points: inputPoints.map((point) => ({
      x: point.x - minX,
      y: point.y - minY,
    })),
  };
}

export function cellAnchorToHalfGrid(
  cell: GridCell,
  anchor: CellAnchor,
): HalfGridPoint {
  const xOffset = anchor.endsWith("left")
    ? 0
    : anchor.endsWith("right")
      ? 2
      : 1;
  const yOffset = anchor.startsWith("top")
    ? 0
    : anchor.startsWith("bottom")
      ? 2
      : 1;
  return {
    x2: cell.x * 2 + xOffset,
    y2: cell.y * 2 + yOffset,
  };
}

/** Snaps an artboard pixel coordinate to the nearest half-cell grid point. */
export function pixelToHalfGrid(
  pixel: { x: number; y: number },
  metrics: SquareGridMetrics,
): HalfGridPoint {
  return {
    x2: clamp(
      Math.round(((pixel.x - metrics.offsetX) / metrics.cellSize) * 2),
      0,
      metrics.columns * 2,
    ),
    y2: clamp(
      Math.round(((pixel.y - metrics.offsetY) / metrics.cellSize) * 2),
      0,
      metrics.rows * 2,
    ),
  };
}

export function isOrthogonalPath(
  points: readonly HalfGridPoint[],
): boolean {
  return points.every(
    (point, index) =>
      index === 0 ||
      point.x2 === points[index - 1].x2 ||
      point.y2 === points[index - 1].y2,
  );
}

/** Removes duplicate and redundant collinear nodes from an orthogonal path. */
export function simplifyOrthogonalPath(
  inputPoints: readonly HalfGridPoint[],
): HalfGridPoint[] {
  const deduplicated = inputPoints.filter(
    (point, index, points) =>
      index === 0 ||
      point.x2 !== points[index - 1].x2 ||
      point.y2 !== points[index - 1].y2,
  );
  const result: HalfGridPoint[] = [];
  for (const point of deduplicated) {
    result.push({ ...point });
    while (result.length >= 3) {
      const a = result[result.length - 3];
      const b = result[result.length - 2];
      const c = result[result.length - 1];
      if (
        (a.x2 === b.x2 && b.x2 === c.x2) ||
        (a.y2 === b.y2 && b.y2 === c.y2)
      ) {
        result.splice(result.length - 2, 1);
      } else {
        break;
      }
    }
  }
  return result;
}

function assertMovableArrowPath(points: readonly HalfGridPoint[]): void {
  if (points.length < 2 || !isOrthogonalPath(points)) {
    throw new RangeError("arrow path must contain an orthogonal route");
  }
}

function assertDistinctArrowEndpoints(points: readonly HalfGridPoint[]): void {
  if (
    points.length < 2 ||
    (points[0].x2 === points[points.length - 1].x2 &&
      points[0].y2 === points[points.length - 1].y2)
  ) {
    throw new RangeError("arrow endpoints must remain distinct");
  }
}

/**
 * Moves one endpoint and repairs its adjacent elbow without imposing a
 * bounding box on the arrow.
 */
export function moveArrowEndpoint(
  inputPath: readonly HalfGridPoint[],
  endpoint: "start" | "end",
  target: HalfGridPoint,
): HalfGridPoint[] {
  assertMovableArrowPath(inputPath);
  const path = inputPath.map((point) => ({ ...point }));
  if (endpoint === "start") {
    const wasHorizontal = path[0].y2 === path[1].y2;
    path[0] = { ...target };
    if (path.length === 2) {
      path.splice(
        1,
        0,
        wasHorizontal
          ? { x2: path[1].x2, y2: target.y2 }
          : { x2: target.x2, y2: path[1].y2 },
      );
    } else if (wasHorizontal) {
      path[1].y2 = target.y2;
    } else {
      path[1].x2 = target.x2;
    }
  } else {
    const last = path.length - 1;
    const wasHorizontal = path[last - 1].y2 === path[last].y2;
    path[last] = { ...target };
    if (path.length === 2) {
      path.splice(
        1,
        0,
        wasHorizontal
          ? { x2: target.x2, y2: path[0].y2 }
          : { x2: path[0].x2, y2: target.y2 },
      );
    } else if (wasHorizontal) {
      path[last - 1].y2 = target.y2;
    } else {
      path[last - 1].x2 = target.x2;
    }
  }
  const simplified = simplifyOrthogonalPath(path);
  assertMovableArrowPath(simplified);
  assertDistinctArrowEndpoints(simplified);
  return simplified;
}

/**
 * Moves a route segment along its normal. The two adjacent route nodes move
 * together, preserving orthogonality of neighboring segments.
 */
export function moveArrowSegment(
  inputPath: readonly HalfGridPoint[],
  segmentIndex: number,
  normalDelta2: number,
): HalfGridPoint[] {
  assertMovableArrowPath(inputPath);
  integer(segmentIndex, "segmentIndex");
  integer(normalDelta2, "normalDelta2");
  if (segmentIndex < 0 || segmentIndex >= inputPath.length - 1) {
    throw new RangeError("segmentIndex is outside the arrow path");
  }
  const path = inputPath.map((point) => ({ ...point }));
  const start = path[segmentIndex];
  const end = path[segmentIndex + 1];
  if (start.y2 === end.y2) {
    start.y2 += normalDelta2;
    end.y2 += normalDelta2;
  } else {
    start.x2 += normalDelta2;
    end.x2 += normalDelta2;
  }
  const simplified = simplifyOrthogonalPath(path);
  assertMovableArrowPath(simplified);
  assertDistinctArrowEndpoints(simplified);
  return simplified;
}

/**
 * FigJam-style path editing: interior segments move normally, while dragging
 * the first or last segment creates a new leg and keeps both endpoints fixed.
 */
export function moveArrowSegmentWithBend(
  inputPath: readonly HalfGridPoint[],
  segmentIndex: number,
  normalDelta2: number,
): HalfGridPoint[] {
  assertMovableArrowPath(inputPath);
  integer(segmentIndex, "segmentIndex");
  integer(normalDelta2, "normalDelta2");
  if (segmentIndex < 0 || segmentIndex >= inputPath.length - 1) {
    throw new RangeError("segmentIndex is outside the arrow path");
  }
  if (normalDelta2 === 0) return inputPath.map((point) => ({ ...point }));

  const path = inputPath.map((point) => ({ ...point }));
  const start = path[segmentIndex];
  const end = path[segmentIndex + 1];
  const horizontal = start.y2 === end.y2;

  if (path.length === 2) {
    const bent = horizontal
      ? [
          path[0],
          { x2: path[0].x2, y2: path[0].y2 + normalDelta2 },
          { x2: path[1].x2, y2: path[1].y2 + normalDelta2 },
          path[1],
        ]
      : [
          path[0],
          { x2: path[0].x2 + normalDelta2, y2: path[0].y2 },
          { x2: path[1].x2 + normalDelta2, y2: path[1].y2 },
          path[1],
        ];
    assertMovableArrowPath(bent);
    return bent;
  }

  if (segmentIndex === 0) {
    const movedStart = horizontal
      ? { x2: start.x2, y2: start.y2 + normalDelta2 }
      : { x2: start.x2 + normalDelta2, y2: start.y2 };
    const movedEnd = horizontal
      ? { x2: end.x2, y2: end.y2 + normalDelta2 }
      : { x2: end.x2 + normalDelta2, y2: end.y2 };
    const bent = simplifyOrthogonalPath([
      path[0],
      movedStart,
      movedEnd,
      ...path.slice(2),
    ]);
    assertMovableArrowPath(bent);
    assertDistinctArrowEndpoints(bent);
    return bent;
  }

  if (segmentIndex === path.length - 2) {
    const movedStart = horizontal
      ? { x2: start.x2, y2: start.y2 + normalDelta2 }
      : { x2: start.x2 + normalDelta2, y2: start.y2 };
    const movedEnd = horizontal
      ? { x2: end.x2, y2: end.y2 + normalDelta2 }
      : { x2: end.x2 + normalDelta2, y2: end.y2 };
    const bent = simplifyOrthogonalPath([
      ...path.slice(0, -2),
      movedStart,
      movedEnd,
      path[path.length - 1],
    ]);
    assertMovableArrowPath(bent);
    assertDistinctArrowEndpoints(bent);
    return bent;
  }

  return moveArrowSegment(path, segmentIndex, normalDelta2);
}

/** Adds an axis-aligned leg to a draft, inserting one elbow when necessary. */
export function extendOrthogonalPath(
  inputPath: readonly GridVertex[],
  target: GridVertex,
): GridVertex[] {
  if (!inputPath.length) return [{ ...target }];
  const path = inputPath.map((point) => ({ ...point }));
  const last = path[path.length - 1];
  if (last.x === target.x && last.y === target.y) return path;
  if (last.x === target.x || last.y === target.y) {
    return [...path, { ...target }];
  }

  const previous = path[path.length - 2];
  const previousHorizontal = previous ? previous.y === last.y : undefined;
  const elbow =
    previousHorizontal === true
      ? { x: last.x, y: target.y }
      : previousHorizontal === false
        ? { x: target.x, y: last.y }
        : Math.abs(target.x - last.x) >= Math.abs(target.y - last.y)
          ? { x: target.x, y: last.y }
          : { x: last.x, y: target.y };
  return [...path, elbow, { ...target }];
}

/** Converts a closed grid-line polygon into the square cells it occupies. */
export function rasterizeOrthogonalPolygon(
  inputVertices: readonly GridVertex[],
): GridCell[] {
  const validation = validatePolygon(inputVertices);
  if (!validation.valid) {
    throw new RangeError(`invalid polygon: ${validation.reason}`);
  }
  const vertices = validation.vertices;
  if (
    vertices.some((point, index) => {
      const next = vertices[(index + 1) % vertices.length];
      return point.x !== next.x && point.y !== next.y;
    })
  ) {
    throw new RangeError("polygon edges must be orthogonal");
  }

  const minX = Math.min(...vertices.map((point) => point.x));
  const minY = Math.min(...vertices.map((point) => point.y));
  const maxX = Math.max(...vertices.map((point) => point.x));
  const maxY = Math.max(...vertices.map((point) => point.y));
  const cells: GridCell[] = [];
  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      const sample = { x: x + 0.5, y: y + 0.5 };
      let inside = false;
      for (let index = 0, previous = vertices.length - 1; index < vertices.length; previous = index, index += 1) {
        const a = vertices[index];
        const b = vertices[previous];
        if (
          (a.y > sample.y) !== (b.y > sample.y) &&
          sample.x <
            ((b.x - a.x) * (sample.y - a.y)) / (b.y - a.y) + a.x
        ) {
          inside = !inside;
        }
      }
      if (inside) cells.push({ x, y });
    }
  }
  if (!cells.length) throw new RangeError("polygon does not occupy any cells");
  return sortCells(cells);
}

function cross(a: GridPoint, b: GridPoint, c: GridPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointOnSegment(
  point: GridPoint,
  start: GridPoint,
  end: GridPoint,
): boolean {
  return (
    cross(start, end, point) === 0 &&
    point.x >= Math.min(start.x, end.x) &&
    point.x <= Math.max(start.x, end.x) &&
    point.y >= Math.min(start.y, end.y) &&
    point.y <= Math.max(start.y, end.y)
  );
}

function segmentsIntersect(
  a: GridPoint,
  b: GridPoint,
  c: GridPoint,
  d: GridPoint,
): boolean {
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  if (
    ((abC > 0 && abD < 0) || (abC < 0 && abD > 0)) &&
    ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))
  ) {
    return true;
  }
  return (
    (abC === 0 && pointOnSegment(c, a, b)) ||
    (abD === 0 && pointOnSegment(d, a, b)) ||
    (cdA === 0 && pointOnSegment(a, c, d)) ||
    (cdB === 0 && pointOnSegment(b, c, d))
  );
}

export function polygonArea(vertices: readonly GridVertex[]): number {
  if (vertices.length < 3) return 0;
  return Math.abs(
    vertices.reduce((sum, vertex, index) => {
      const next = vertices[(index + 1) % vertices.length];
      return sum + vertex.x * next.y - next.x * vertex.y;
    }, 0) / 2,
  );
}

/** Removes closing duplicates, consecutive duplicates, and collinear nodes. */
export function simplifyPolygon(
  inputVertices: readonly GridVertex[],
): GridVertex[] {
  let vertices = inputVertices.map((vertex) => ({ ...vertex }));
  if (
    vertices.length > 1 &&
    pointKey(vertices[0]) === pointKey(vertices[vertices.length - 1])
  ) {
    vertices = vertices.slice(0, -1);
  }
  vertices = vertices.filter(
    (vertex, index, points) =>
      index === 0 || pointKey(vertex) !== pointKey(points[index - 1]),
  );

  let changed = true;
  while (changed && vertices.length >= 3) {
    changed = false;
    for (let index = 0; index < vertices.length; index += 1) {
      const previous = vertices[(index - 1 + vertices.length) % vertices.length];
      const current = vertices[index];
      const next = vertices[(index + 1) % vertices.length];
      if (cross(previous, current, next) === 0) {
        vertices.splice(index, 1);
        changed = true;
        break;
      }
    }
  }
  return vertices;
}

export function validatePolygon(
  inputVertices: readonly GridVertex[],
): PolygonValidation {
  const vertices = simplifyPolygon(inputVertices);
  if (vertices.length < 3) {
    return { valid: false, vertices, reason: "too-few-points" };
  }
  if (new Set(vertices.map(pointKey)).size !== vertices.length) {
    return { valid: false, vertices, reason: "duplicate-vertex" };
  }
  for (let first = 0; first < vertices.length; first += 1) {
    const firstNext = (first + 1) % vertices.length;
    for (let second = first + 1; second < vertices.length; second += 1) {
      const secondNext = (second + 1) % vertices.length;
      if (
        first === second ||
        firstNext === second ||
        secondNext === first
      ) {
        continue;
      }
      if (
        segmentsIntersect(
          vertices[first],
          vertices[firstNext],
          vertices[second],
          vertices[secondNext],
        )
      ) {
        return {
          valid: false,
          vertices,
          reason: "self-intersection",
        };
      }
    }
  }
  const area = polygonArea(vertices);
  if (area === 0) {
    return { valid: false, vertices, reason: "zero-area" };
  }
  return { valid: true, vertices, area };
}

function validateRemap(remap: GridRemap): void {
  positiveInteger(remap.fromColumns, "fromColumns");
  positiveInteger(remap.fromRows, "fromRows");
  positiveInteger(remap.toColumns, "toColumns");
  positiveInteger(remap.toRows, "toRows");
}

/** Proportionally remaps a grid-line polygon vertex. */
export function remapGridVertex(
  vertex: GridVertex,
  remap: GridRemap,
): GridVertex {
  validateRemap(remap);
  return {
    x: clamp(
      Math.round((vertex.x * remap.toColumns) / remap.fromColumns),
      0,
      remap.toColumns,
    ),
    y: clamp(
      Math.round((vertex.y * remap.toRows) / remap.fromRows),
      0,
      remap.toRows,
    ),
  };
}

/** Proportionally remaps an absolute half-cell Arrow path. */
export function remapHalfGridPath(
  inputPath: readonly HalfGridPoint[],
  remap: GridRemap,
): HalfGridPoint[] {
  validateRemap(remap);
  const path = inputPath.map((point) => ({
    x2: clamp(
      Math.round((point.x2 * remap.toColumns) / remap.fromColumns),
      0,
      remap.toColumns * 2,
    ),
    y2: clamp(
      Math.round((point.y2 * remap.toRows) / remap.fromRows),
      0,
      remap.toRows * 2,
    ),
  }));
  return simplifyOrthogonalPath(path);
}
