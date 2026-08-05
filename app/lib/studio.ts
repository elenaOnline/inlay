/**
 * Framework-independent data model and editing operations for the wireframe
 * studio. Every helper is immutable: pass the returned value back into UI
 * state rather than mutating the input project, screen, or block.
 */

export type Tool =
  | "select"
  | "block"
  | "text"
  | "arrow"
  | "freeform"
  | "pan";

export type BlockKind =
  | "plain"
  | "text"
  | "image"
  | "button"
  | "input"
  | "card"
  | "header"
  | "navigation"
  | "slider"
  | "divider"
  | "arrow"
  | "compound";

export interface GridCell {
  /** Zero-based column, relative to the block's bounding box. */
  x: number;
  /** Zero-based row, relative to the block's bounding box. */
  y: number;
}

export interface BlockStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  radius: number;
  textColor: string;
}

export interface Block {
  id: string;
  name: string;
  kind: BlockKind;
  /** Zero-based grid column. */
  x: number;
  /** Zero-based grid row. */
  y: number;
  /** Width in grid cells. */
  width: number;
  /** Height in grid cells. */
  height: number;
  /**
   * Occupied cells for a non-rectangular union, relative to x/y. Undefined
   * means the entire rectangular bounding box is occupied.
   */
  cells?: GridCell[];
  label: string;
  style: BlockStyle;
  zIndex: number;
  locked: boolean;
  hidden: boolean;
}

export interface GridSettings {
  columns: number;
  rows: number;
  /** Canvas width in CSS pixels. */
  width: number;
  /** Canvas height in CSS pixels. */
  height: number;
  /** Inner canvas padding in CSS pixels. */
  padding: number;
  /** Visual gutter between grid cells in CSS pixels. */
  gap: number;
  visible: boolean;
}

export interface Screen {
  id: string;
  name: string;
  /** Optional human-readable purpose carried into agent handoffs. */
  intent?: string;
  grid: GridSettings;
  blocks: Block[];
}

export interface Project {
  id: string;
  name: string;
  version: 1;
  screens: Screen[];
  activeScreenId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBlockInput {
  id?: string;
  name?: string;
  kind?: BlockKind;
  x: number;
  y: number;
  width: number;
  height: number;
  cells?: GridCell[];
  label?: string;
  style?: Partial<BlockStyle>;
  zIndex?: number;
  locked?: boolean;
  hidden?: boolean;
}

export interface CreateScreenInput {
  id?: string;
  name?: string;
  intent?: string;
  grid?: Partial<GridSettings>;
  blocks?: Block[];
}

export interface CreateProjectInput {
  id?: string;
  name?: string;
  screens?: Screen[];
  activeScreenId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  limit: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const TOOLS: readonly Tool[] = [
  "select",
  "block",
  "text",
  "arrow",
  "freeform",
  "pan",
];

const BLOCK_KINDS: readonly BlockKind[] = [
  "plain",
  "text",
  "image",
  "button",
  "input",
  "card",
  "header",
  "navigation",
  "slider",
  "divider",
  "arrow",
  "compound",
];

export const DEFAULT_BLOCK_STYLE: Readonly<BlockStyle> = Object.freeze({
  fill: "#e8e3d9",
  stroke: "#25231f",
  strokeWidth: 2,
  opacity: 0.72,
  radius: 3,
  textColor: "#25231f",
});

export const DEFAULT_GRID: Readonly<GridSettings> = Object.freeze({
  columns: 12,
  rows: 16,
  width: 960,
  height: 720,
  padding: 24,
  gap: 4,
  visible: true,
});

let fallbackIdCounter = 0;

/** Creates a stable-enough client-side identifier without requiring the DOM. */
export function createId(prefix = "item"): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID === "function") {
    return `${prefix}_${randomUUID.call(globalThis.crypto)}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackIdCounter.toString(36)}`;
}

function integer(value: number, minimum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.max(minimum, Math.round(value));
}

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function now(): string {
  return new Date().toISOString();
}

function cloneStyle(style: Partial<BlockStyle> = {}): BlockStyle {
  return {
    fill: style.fill ?? DEFAULT_BLOCK_STYLE.fill,
    stroke: style.stroke ?? DEFAULT_BLOCK_STYLE.stroke,
    strokeWidth: Math.max(0, finite(style.strokeWidth ?? DEFAULT_BLOCK_STYLE.strokeWidth, 2)),
    opacity: clamp(finite(style.opacity ?? DEFAULT_BLOCK_STYLE.opacity, 0.72), 0, 1),
    radius: Math.max(0, finite(style.radius ?? DEFAULT_BLOCK_STYLE.radius, 3)),
    textColor: style.textColor ?? DEFAULT_BLOCK_STYLE.textColor,
  };
}

function normalizedCells(
  cells: readonly GridCell[] | undefined,
  width: number,
  height: number,
): GridCell[] | undefined {
  if (!cells) return undefined;
  const seen = new Set<string>();
  const result: GridCell[] = [];
  for (const cell of cells) {
    const x = integer(cell.x, 0);
    const y = integer(cell.y, 0);
    if (x >= width || y >= height) continue;
    const key = `${x}:${y}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ x, y });
    }
  }
  result.sort((a, b) => a.y - b.y || a.x - b.x);
  return result.length > 0 ? result : undefined;
}

/** Construct and normalize a block. */
export function createBlock(input: CreateBlockInput): Block {
  const width = integer(input.width, 1);
  const height = integer(input.height, 1);
  return {
    id: input.id ?? createId("block"),
    name: input.name?.trim() || "Block",
    kind: input.kind ?? "plain",
    x: integer(input.x, 0),
    y: integer(input.y, 0),
    width,
    height,
    cells: normalizedCells(input.cells, width, height),
    label: input.label ?? "",
    style: cloneStyle(input.style),
    zIndex: integer(input.zIndex ?? 0, 0),
    locked: input.locked ?? false,
    hidden: input.hidden ?? false,
  };
}

/** Construct a screen using practical desktop-grid defaults. */
export function createScreen(input: CreateScreenInput = {}): Screen {
  const grid = input.grid ?? {};
  return {
    id: input.id ?? createId("screen"),
    name: input.name?.trim() || "Untitled screen",
    intent: input.intent?.slice(0, 600) ?? "",
    grid: {
      columns: integer(grid.columns ?? DEFAULT_GRID.columns, 1),
      rows: integer(grid.rows ?? DEFAULT_GRID.rows, 1),
      width: integer(grid.width ?? DEFAULT_GRID.width, 80),
      height: integer(grid.height ?? DEFAULT_GRID.height, 80),
      padding: integer(grid.padding ?? DEFAULT_GRID.padding, 0),
      gap: integer(grid.gap ?? DEFAULT_GRID.gap, 0),
      visible: grid.visible ?? DEFAULT_GRID.visible,
    },
    blocks: (input.blocks ?? []).map((block) =>
      createBlock({ ...block, style: block.style }),
    ),
  };
}

/** Construct a project. An empty screen list automatically receives one screen. */
export function createProject(input: CreateProjectInput = {}): Project {
  const screens =
    input.screens && input.screens.length > 0
      ? input.screens.map((screen) => createScreen(screen))
      : [createScreen({ name: "Screen 1" })];
  const timestamp = now();
  return {
    id: input.id ?? createId("project"),
    name: input.name?.trim() || "Untitled project",
    version: 1,
    screens,
    activeScreenId:
      screens.some((screen) => screen.id === input.activeScreenId)
        ? input.activeScreenId!
        : screens[0].id,
    createdAt: input.createdAt ?? timestamp,
    updatedAt: input.updatedAt ?? timestamp,
  };
}

/** A fresh starter project each time; preferable to sharing mutable defaults. */
export function createDefaultProject(): Project {
  return createProject({ name: "Untitled wireframe" });
}

export function getActiveScreen(project: Project): Screen {
  return (
    project.screens.find((screen) => screen.id === project.activeScreenId) ??
    project.screens[0]
  );
}

function touchProject(project: Project, patch: Partial<Project>): Project {
  return { ...project, ...patch, updatedAt: now() };
}

/** Add a screen, inheriting the active screen's grid unless one is supplied. */
export function addScreen(
  project: Project,
  input: CreateScreenInput = {},
): Project {
  const active = getActiveScreen(project);
  const screen = createScreen({
    ...input,
    name: input.name ?? `Screen ${project.screens.length + 1}`,
    grid: input.grid ?? active?.grid,
  });
  return touchProject(project, {
    screens: [...project.screens, screen],
    activeScreenId: screen.id,
  });
}

export function updateScreen(
  project: Project,
  screenId: string,
  patch: Partial<Omit<Screen, "id" | "blocks">> & {
    blocks?: Block[];
    grid?: Partial<GridSettings>;
  },
): Project {
  let changed = false;
  const screens = project.screens.map((screen) => {
    if (screen.id !== screenId) return screen;
    changed = true;
    return createScreen({
      ...screen,
      ...patch,
      id: screen.id,
      name: patch.name ?? screen.name,
      grid: { ...screen.grid, ...patch.grid },
      blocks: patch.blocks ?? screen.blocks,
    });
  });
  return changed ? touchProject(project, { screens }) : project;
}

/** Delete a screen. The final screen is cleared rather than removed. */
export function deleteScreen(project: Project, screenId: string): Project {
  if (!project.screens.some((screen) => screen.id === screenId)) return project;
  if (project.screens.length === 1) {
    const only = project.screens[0];
    const cleared = { ...only, blocks: [] };
    return touchProject(project, { screens: [cleared] });
  }
  const deletedIndex = project.screens.findIndex(
    (screen) => screen.id === screenId,
  );
  const screens = project.screens.filter((screen) => screen.id !== screenId);
  const activeScreenId =
    project.activeScreenId === screenId
      ? screens[Math.min(deletedIndex, screens.length - 1)].id
      : project.activeScreenId;
  return touchProject(project, { screens, activeScreenId });
}

export function duplicateScreen(project: Project, screenId: string): Project {
  const index = project.screens.findIndex((screen) => screen.id === screenId);
  if (index < 0) return project;
  const source = project.screens[index];
  const duplicate = createScreen({
    name: `${source.name} copy`,
    intent: source.intent,
    grid: source.grid,
    blocks: source.blocks.map((block) => ({
      ...block,
      id: createId("block"),
      style: { ...block.style },
      cells: block.cells?.map((cell) => ({ ...cell })),
    })),
  });
  const screens = [...project.screens];
  screens.splice(index + 1, 0, duplicate);
  return touchProject(project, {
    screens,
    activeScreenId: duplicate.id,
  });
}

export function setActiveScreen(project: Project, screenId: string): Project {
  if (
    project.activeScreenId === screenId ||
    !project.screens.some((screen) => screen.id === screenId)
  ) {
    return project;
  }
  return touchProject(project, { activeScreenId: screenId });
}

/** Clamp a block's bounds to a screen while preserving at least one cell. */
export function constrainBlock(block: Block, grid: GridSettings): Block {
  const x = clamp(integer(block.x, 0), 0, grid.columns - 1);
  const y = clamp(integer(block.y, 0), 0, grid.rows - 1);
  const width = clamp(integer(block.width, 1), 1, grid.columns - x);
  const height = clamp(integer(block.height, 1), 1, grid.rows - y);
  return {
    ...block,
    x,
    y,
    width,
    height,
    cells: normalizedCells(block.cells, width, height),
  };
}

export function addBlock(screen: Screen, input: CreateBlockInput): Screen {
  const block = constrainBlock(createBlock(input), screen.grid);
  const zIndex =
    input.zIndex ??
    screen.blocks.reduce((highest, item) => Math.max(highest, item.zIndex), -1) +
      1;
  return { ...screen, blocks: [...screen.blocks, { ...block, zIndex }] };
}

export function updateBlock(
  screen: Screen,
  blockId: string,
  patch: Partial<Omit<Block, "id">>,
): Screen {
  let changed = false;
  const blocks = screen.blocks.map((block) => {
    if (block.id !== blockId) return block;
    changed = true;
    return constrainBlock(
      createBlock({
        ...block,
        ...patch,
        id: block.id,
        style: { ...block.style, ...patch.style },
        cells: patch.cells ?? block.cells,
      }),
      screen.grid,
    );
  });
  return changed ? { ...screen, blocks } : screen;
}

export function deleteBlock(screen: Screen, blockId: string): Screen {
  if (!screen.blocks.some((block) => block.id === blockId)) return screen;
  return {
    ...screen,
    blocks: screen.blocks.filter((block) => block.id !== blockId),
  };
}

export function deleteBlocks(
  screen: Screen,
  blockIds: readonly string[],
): Screen {
  const ids = new Set(blockIds);
  if (!screen.blocks.some((block) => ids.has(block.id))) return screen;
  return { ...screen, blocks: screen.blocks.filter((block) => !ids.has(block.id)) };
}

/** Duplicate a block with a small grid offset when room is available. */
export function duplicateBlock(
  screen: Screen,
  blockId: string,
): { screen: Screen; block: Block | null } {
  const source = screen.blocks.find((block) => block.id === blockId);
  if (!source) return { screen, block: null };
  const duplicate = constrainBlock(
    createBlock({
      ...source,
      id: undefined,
      name: `${source.name} copy`,
      x: source.x + (source.x + source.width < screen.grid.columns ? 1 : 0),
      y: source.y + (source.y + source.height < screen.grid.rows ? 1 : 0),
      cells: source.cells?.map((cell) => ({ ...cell })),
      style: { ...source.style },
      zIndex:
        screen.blocks.reduce(
          (highest, block) => Math.max(highest, block.zIndex),
          -1,
        ) + 1,
    }),
    screen.grid,
  );
  const index = screen.blocks.findIndex((block) => block.id === blockId);
  const blocks = [...screen.blocks];
  blocks.splice(index + 1, 0, duplicate);
  return { screen: { ...screen, blocks }, block: duplicate };
}

/** Move a block to an absolute grid coordinate. */
export function moveBlock(
  screen: Screen,
  blockId: string,
  position: { x: number; y: number },
): Screen {
  return updateBlock(screen, blockId, position);
}

/** Resize/reposition a block using an absolute grid-aligned rectangle. */
export function resizeBlock(
  screen: Screen,
  blockId: string,
  bounds: { x?: number; y?: number; width: number; height: number },
): Screen {
  return updateBlock(screen, blockId, bounds);
}

/** Translate all selected blocks by a grid-cell delta. */
export function moveBlocks(
  screen: Screen,
  blockIds: readonly string[],
  delta: { dx: number; dy: number },
): Screen {
  const ids = new Set(blockIds);
  const blocks = screen.blocks.map((block) =>
    ids.has(block.id) && !block.locked
      ? constrainBlock(
          { ...block, x: block.x + delta.dx, y: block.y + delta.dy },
          screen.grid,
        )
      : block,
  );
  return { ...screen, blocks };
}

function occupiedAbsoluteCells(block: Block): GridCell[] {
  if (block.cells) {
    return block.cells.map((cell) => ({
      x: block.x + cell.x,
      y: block.y + cell.y,
    }));
  }
  const cells: GridCell[] = [];
  for (let y = block.y; y < block.y + block.height; y += 1) {
    for (let x = block.x; x < block.x + block.width; x += 1) {
      cells.push({ x, y });
    }
  }
  return cells;
}

/**
 * Replace selected blocks with one compound cell-set block. Rectangles,
 * existing compounds, overlaps, and disconnected selections are supported.
 */
export function unionBlocks(
  screen: Screen,
  blockIds: readonly string[],
): { screen: Screen; block: Block | null } {
  const ids = new Set(blockIds);
  const selected = screen.blocks.filter((block) => ids.has(block.id));
  if (selected.length === 0) return { screen, block: null };

  const cellMap = new Map<string, GridCell>();
  for (const block of selected) {
    for (const cell of occupiedAbsoluteCells(block)) {
      cellMap.set(`${cell.x}:${cell.y}`, cell);
    }
  }
  const absoluteCells = [...cellMap.values()];
  const minX = Math.min(...absoluteCells.map((cell) => cell.x));
  const minY = Math.min(...absoluteCells.map((cell) => cell.y));
  const maxX = Math.max(...absoluteCells.map((cell) => cell.x));
  const maxY = Math.max(...absoluteCells.map((cell) => cell.y));
  const source = selected[selected.length - 1];
  const union = createBlock({
    name: selected.length === 1 ? source.name : "Union",
    kind: "compound",
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    cells: absoluteCells.map((cell) => ({
      x: cell.x - minX,
      y: cell.y - minY,
    })),
    label: source.label,
    style: source.style,
    zIndex: Math.max(...selected.map((block) => block.zIndex)),
  });
  const insertionIndex = screen.blocks.findIndex((block) => ids.has(block.id));
  const remaining = screen.blocks.filter((block) => !ids.has(block.id));
  remaining.splice(insertionIndex, 0, union);
  return { screen: { ...screen, blocks: remaining }, block: union };
}

/** Initialize bounded undo/redo history. */
export function createHistory<T>(present: T, limit = 60): HistoryState<T> {
  return { past: [], present, future: [], limit: integer(limit, 1) };
}

export function commitHistory<T>(
  history: HistoryState<T>,
  next: T,
): HistoryState<T> {
  if (Object.is(history.present, next)) return history;
  return {
    ...history,
    past: [...history.past, history.present].slice(-history.limit),
    present: next,
    future: [],
  };
}

export function undoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (history.past.length === 0) return history;
  return {
    ...history,
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future].slice(0, history.limit),
  };
}

export function redoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (history.future.length === 0) return history;
  return {
    ...history,
    past: [...history.past, history.present].slice(-history.limit),
    present: history.future[0],
    future: history.future.slice(1),
  };
}

export function canUndo<T>(history: HistoryState<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: HistoryState<T>): boolean {
  return history.future.length > 0;
}

export function serializeProject(project: Project, pretty = false): string {
  return JSON.stringify(project, null, pretty ? 2 : undefined);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function numberValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readStyle(value: unknown): BlockStyle {
  const record = isRecord(value) ? value : {};
  return cloneStyle({
    fill: stringValue(record.fill, DEFAULT_BLOCK_STYLE.fill),
    stroke: stringValue(record.stroke, DEFAULT_BLOCK_STYLE.stroke),
    strokeWidth: numberValue(record.strokeWidth, DEFAULT_BLOCK_STYLE.strokeWidth),
    opacity: numberValue(record.opacity, DEFAULT_BLOCK_STYLE.opacity),
    radius: numberValue(record.radius, DEFAULT_BLOCK_STYLE.radius),
    textColor: stringValue(record.textColor, DEFAULT_BLOCK_STYLE.textColor),
  });
}

function readBlock(value: unknown): Block | null {
  if (!isRecord(value)) return null;
  const kind = BLOCK_KINDS.includes(value.kind as BlockKind)
    ? (value.kind as BlockKind)
    : "plain";
  const rawCells = Array.isArray(value.cells)
    ? value.cells
        .filter(isRecord)
        .map((cell) => ({
          x: numberValue(cell.x, 0),
          y: numberValue(cell.y, 0),
        }))
    : undefined;
  return createBlock({
    id: stringValue(value.id, createId("block")),
    name: stringValue(value.name, "Block"),
    kind,
    x: numberValue(value.x, 0),
    y: numberValue(value.y, 0),
    width: numberValue(value.width, 1),
    height: numberValue(value.height, 1),
    cells: rawCells,
    label: stringValue(value.label, ""),
    style: readStyle(value.style),
    zIndex: numberValue(value.zIndex, 0),
    locked: booleanValue(value.locked, false),
    hidden: booleanValue(value.hidden, false),
  });
}

function readScreen(value: unknown): Screen | null {
  if (!isRecord(value)) return null;
  const rawGrid = isRecord(value.grid) ? value.grid : {};
  const blocks = Array.isArray(value.blocks)
    ? value.blocks.map(readBlock).filter((block): block is Block => block !== null)
    : [];
  return createScreen({
    id: stringValue(value.id, createId("screen")),
    name: stringValue(value.name, "Untitled screen"),
    grid: {
      columns: numberValue(rawGrid.columns, DEFAULT_GRID.columns),
      rows: numberValue(rawGrid.rows, DEFAULT_GRID.rows),
      width: numberValue(rawGrid.width, DEFAULT_GRID.width),
      height: numberValue(rawGrid.height, DEFAULT_GRID.height),
      padding: numberValue(rawGrid.padding, DEFAULT_GRID.padding),
      gap: numberValue(rawGrid.gap, DEFAULT_GRID.gap),
      visible: booleanValue(rawGrid.visible, DEFAULT_GRID.visible),
    },
    blocks,
  });
}

/**
 * Parse unknown/localStorage data without throwing. Invalid roots return null;
 * recoverable fields are normalized and missing optional fields get defaults.
 */
export function parseProject(input: string | unknown): Project | null {
  let value: unknown = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input) as unknown;
    } catch {
      return null;
    }
  }
  if (!isRecord(value) || !Array.isArray(value.screens)) return null;
  const screens = value.screens
    .map(readScreen)
    .filter((screen): screen is Screen => screen !== null);
  if (screens.length === 0) return null;
  const requestedActive = stringValue(value.activeScreenId, screens[0].id);
  return createProject({
    id: stringValue(value.id, createId("project")),
    name: stringValue(value.name, "Untitled project"),
    screens,
    activeScreenId: screens.some((screen) => screen.id === requestedActive)
      ? requestedActive
      : screens[0].id,
    createdAt: stringValue(value.createdAt, now()),
    updatedAt: stringValue(value.updatedAt, now()),
  });
}

/** Read a project from storage without throwing on privacy/quota exceptions. */
export function loadProject(
  storage: StorageLike,
  key = "wireframe-studio.project",
): Project | null {
  try {
    const stored = storage.getItem(key);
    return stored === null ? null : parseProject(stored);
  } catch {
    return null;
  }
}

/** Write a project to storage. Returns false for quota/privacy exceptions. */
export function saveProject(
  storage: StorageLike,
  project: Project,
  key = "wireframe-studio.project",
): boolean {
  try {
    storage.setItem(key, serializeProject(project));
    return true;
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function cssValue(value: string): string {
  return value.replace(/[;{}]/g, "");
}

interface PixelMetrics {
  cellWidth: number;
  cellHeight: number;
  pitchX: number;
  pitchY: number;
}

function pixelMetrics(grid: GridSettings): PixelMetrics {
  const drawableWidth =
    grid.width - 2 * grid.padding - (grid.columns - 1) * grid.gap;
  const drawableHeight =
    grid.height - 2 * grid.padding - (grid.rows - 1) * grid.gap;
  const cellWidth = Math.max(1, drawableWidth / grid.columns);
  const cellHeight = Math.max(1, drawableHeight / grid.rows);
  return {
    cellWidth,
    cellHeight,
    pitchX: cellWidth + grid.gap,
    pitchY: cellHeight + grid.gap,
  };
}

function formatNumber(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function blockPixelBounds(block: Block, metrics: PixelMetrics, grid: GridSettings) {
  return {
    left: grid.padding + block.x * metrics.pitchX,
    top: grid.padding + block.y * metrics.pitchY,
    width: block.width * metrics.cellWidth + (block.width - 1) * grid.gap,
    height: block.height * metrics.cellHeight + (block.height - 1) * grid.gap,
  };
}

interface Edge {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

function compoundPath(block: Block, metrics: PixelMetrics, grid: GridSettings): string {
  const occupied = new Set(
    (block.cells ?? []).map((cell) => `${cell.x}:${cell.y}`),
  );
  const edges: Edge[] = [];
  const x0 = (column: number) => column * metrics.pitchX;
  const x1 = (column: number) =>
    column * metrics.pitchX + metrics.cellWidth + (column < block.width - 1 ? grid.gap : 0);
  const y0 = (row: number) => row * metrics.pitchY;
  const y1 = (row: number) =>
    row * metrics.pitchY + metrics.cellHeight + (row < block.height - 1 ? grid.gap : 0);

  for (const cell of block.cells ?? []) {
    const { x, y } = cell;
    if (!occupied.has(`${x}:${y - 1}`)) {
      edges.push({ fromX: x0(x), fromY: y0(y), toX: x1(x), toY: y0(y) });
    }
    if (!occupied.has(`${x + 1}:${y}`)) {
      edges.push({ fromX: x1(x), fromY: y0(y), toX: x1(x), toY: y1(y) });
    }
    if (!occupied.has(`${x}:${y + 1}`)) {
      edges.push({ fromX: x1(x), fromY: y1(y), toX: x0(x), toY: y1(y) });
    }
    if (!occupied.has(`${x - 1}:${y}`)) {
      edges.push({ fromX: x0(x), fromY: y1(y), toX: x0(x), toY: y0(y) });
    }
  }

  const remaining = [...edges];
  const paths: string[] = [];
  while (remaining.length > 0) {
    const first = remaining.shift()!;
    const commands = [
      `M${formatNumber(first.fromX)} ${formatNumber(first.fromY)}`,
      `L${formatNumber(first.toX)} ${formatNumber(first.toY)}`,
    ];
    let x = first.toX;
    let y = first.toY;
    while (x !== first.fromX || y !== first.fromY) {
      const nextIndex = remaining.findIndex(
        (edge) => edge.fromX === x && edge.fromY === y,
      );
      if (nextIndex < 0) break;
      const next = remaining.splice(nextIndex, 1)[0];
      x = next.toX;
      y = next.toY;
      commands.push(`L${formatNumber(x)} ${formatNumber(y)}`);
    }
    commands.push("Z");
    paths.push(commands.join(" "));
  }
  return paths.join(" ");
}

function semanticTag(kind: BlockKind): "div" | "section" | "header" | "nav" | "button" {
  if (kind === "header") return "header";
  if (kind === "navigation") return "nav";
  if (kind === "button") return "button";
  if (kind === "card") return "section";
  return "div";
}

function defaultLabel(kind: BlockKind): string {
  switch (kind) {
    case "image":
      return "Image";
    case "button":
      return "Button";
    case "input":
      return "Input";
    case "slider":
      return "Slider";
    case "navigation":
      return "Navigation";
    case "header":
      return "Header";
    case "arrow":
      return "→";
    default:
      return "";
  }
}

function exportBlock(
  block: Block,
  screen: Screen,
  metrics: PixelMetrics,
): string {
  if (block.hidden) return "";
  const bounds = blockPixelBounds(block, metrics, screen.grid);
  const label = escapeHtml(block.label || defaultLabel(block.kind));
  const sharedStyle = [
    `--fill:${cssValue(block.style.fill)}`,
    `--stroke:${cssValue(block.style.stroke)}`,
    `--stroke-width:${formatNumber(block.style.strokeWidth)}px`,
    `--opacity:${formatNumber(block.style.opacity)}`,
    `--radius:${formatNumber(block.style.radius)}px`,
    `--text:${cssValue(block.style.textColor)}`,
    `left:${formatNumber(bounds.left)}px`,
    `top:${formatNumber(bounds.top)}px`,
    `width:${formatNumber(bounds.width)}px`,
    `height:${formatNumber(bounds.height)}px`,
    `z-index:${block.zIndex}`,
  ].join(";");
  const attrs = `class="block block--${block.kind}" data-block-id="${escapeHtml(block.id)}" data-kind="${block.kind}" style="${escapeHtml(sharedStyle)}"`;
  if (block.cells) {
    const path = compoundPath(block, metrics, screen.grid);
    return `    <div ${attrs} aria-label="${escapeHtml(block.name)}">
      <svg class="compound-shape" viewBox="0 0 ${formatNumber(bounds.width)} ${formatNumber(bounds.height)}" preserveAspectRatio="none" aria-hidden="true">
        <path d="${path}" />
      </svg>
      ${label ? `<span class="block__label">${label}</span>` : ""}
    </div>`;
  }

  if (block.kind === "image") {
    return `    <figure ${attrs}><div class="image-mark" aria-hidden="true">▧</div>${label ? `<figcaption>${label}</figcaption>` : ""}</figure>`;
  }
  if (block.kind === "input") {
    return `    <label ${attrs}><span class="sr-only">${label || "Input"}</span><input type="text" placeholder="${label || "Input"}" disabled /></label>`;
  }
  if (block.kind === "slider") {
    return `    <label ${attrs}><span class="sr-only">${label || "Slider"}</span><input type="range" value="50" disabled /></label>`;
  }
  if (block.kind === "divider") {
    return `    <div ${attrs} role="separator"></div>`;
  }
  const tag = semanticTag(block.kind);
  const type = tag === "button" ? ' type="button"' : "";
  return `    <${tag} ${attrs}${type}>${label ? `<span class="block__label">${label}</span>` : ""}</${tag}>`;
}

/**
 * Export one screen as a complete, dependency-free HTML document. Geometry is
 * emitted in pixels from grid settings, so it remains exact for every grid
 * fidelity, padding, and gutter combination.
 */
export function exportScreenHtml(screen: Screen): string {
  const normalized = createScreen(screen);
  const intent = normalized.intent?.trim() ?? "";
  const description =
    intent || `Structural wireframe for ${normalized.name}, exported from Inlay.`;
  const metrics = pixelMetrics(normalized.grid);
  const blocks = [...normalized.blocks]
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((block) => exportBlock(block, normalized, metrics))
    .filter(Boolean)
    .join("\n");
  const gridBackground = normalized.grid.visible
    ? `background-image:linear-gradient(to right,rgba(37,35,31,.10) 1px,transparent 1px),linear-gradient(to bottom,rgba(37,35,31,.10) 1px,transparent 1px);background-size:${formatNumber(metrics.pitchX)}px ${formatNumber(metrics.pitchY)}px;background-position:${normalized.grid.padding}px ${normalized.grid.padding}px;`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(normalized.name)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta name="generator" content="Inlay" />
  <meta name="inlay:handoff" content="Structure, hierarchy, and geometry are authoritative; visual styling is illustrative." />
  <style>
    *,*::before,*::after{box-sizing:border-box}
    html,body{margin:0;min-height:100%;background:#f5f3ee;color:#25231f;font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    body{display:grid;place-items:center;padding:24px}
    .wireframe{position:relative;flex:none;width:${normalized.grid.width}px;height:${normalized.grid.height}px;overflow:hidden;background-color:#fff;${gridBackground}box-shadow:0 12px 40px rgba(37,35,31,.12)}
    .block{position:absolute;display:grid;place-items:center;margin:0;border:var(--stroke-width) solid var(--stroke);border-radius:var(--radius);background:color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent);color:var(--text);font:500 14px/1.2 inherit;text-align:center;overflow:hidden}
    .block__label{position:relative;z-index:1;padding:4px 8px}
    .block--button{cursor:default}
    .block--image{grid-template-rows:1fr auto}
    .image-mark{align-self:end;font-size:28px;opacity:.7}
    figcaption{padding:5px;font-size:12px}
    .block--input,.block--slider{padding:8px}
    .block input{width:100%;min-width:0;font:inherit}
    .block--divider{border:0;border-top:var(--stroke-width) solid var(--stroke);border-radius:0;background:none}
    .block--arrow{border:0;background:none;font-size:28px;overflow:visible}
    .block:has(.compound-shape){border:0;border-radius:0;background:none;overflow:visible}
    .compound-shape{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
    .compound-shape path{fill:var(--fill);fill-opacity:var(--opacity);stroke:var(--stroke);stroke-width:var(--stroke-width);stroke-linejoin:round;vector-effect:non-scaling-stroke}
    .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
  </style>
</head>
<body>
  <main class="wireframe" aria-label="${escapeHtml(normalized.name)}" data-screen-intent="${escapeHtml(intent)}" data-grid-columns="${normalized.grid.columns}" data-grid-rows="${normalized.grid.rows}">
${blocks}
  </main>
</body>
</html>`;
}

/** Public readonly lists for tool palettes and style menus. */
export const AVAILABLE_TOOLS = TOOLS;
export const AVAILABLE_BLOCK_KINDS = BLOCK_KINDS;
