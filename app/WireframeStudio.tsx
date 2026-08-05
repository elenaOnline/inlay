"use client";

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  deriveUnionBoundaryRuns,
  extendOrthogonalPath,
  gridCountsForCellSize,
  insetRectGeometry,
  insetRectStyle,
  moveArrowEndpoint,
  moveArrowSegmentWithBend,
  normalizeCells,
  rasterizeOrthogonalPolygon,
  reframePath,
  resizeUnionBoundary,
  squareGridMetrics,
  validatePolygon,
  type HalfGridPoint,
  type UnionBoundaryRun,
} from "./lib/geometry";

type Tool = "select" | "block" | "text" | "arrow" | "pen";
type BlockKind =
  | "plain"
  | "container"
  | "image"
  | "button"
  | "input"
  | "card"
  | "navigation"
  | "video"
  | "slider"
  | "header"
  | "main"
  | "aside"
  | "footer"
  | "textarea"
  | "select"
  | "heading"
  | "paragraph"
  | "progress"
  | "divider"
  | "compound";
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

type GridSettings = {
  columns: number;
  rows: number;
  cellSize: number;
  gap: number;
  width: number;
  height: number;
  visible: boolean;
};

type GridCell = { x: number; y: number };
type TextAnchor =
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "center"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right";

type StudioBlock = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tool: Exclude<Tool, "select">;
  kind: BlockKind;
  label: string;
  color: string;
  opacity: number;
  borderColor: string;
  borderWidth: number;
  radius: number;
  parentId?: string;
  points?: GridCell[];
  unionCells?: GridCell[];
  textAnchor?: TextAnchor;
  textAlign?: "left" | "center" | "right";
  textWeight?: "regular" | "bold";
  textWrap?: boolean;
  arrowStartAnchor?: TextAnchor;
  arrowEndAnchor?: TextAnchor;
  pointSpace?: "cells" | "vertices";
};

type StudioScreen = {
  id: string;
  name: string;
  intent?: string;
  blocks: StudioBlock[];
  grid: GridSettings;
};

type ProjectState = {
  screens: StudioScreen[];
  activeScreenId: string;
};

type SaveStatus = "saving" | "saved" | "unavailable";

type DrawInteraction = {
  mode: "draw";
  start: GridCell;
  current: GridCell;
  tool: Exclude<Tool, "select">;
  points: GridCell[];
};

type MarqueeInteraction = {
  mode: "marquee";
  start: GridCell;
  current: GridCell;
  additive: boolean;
  originalSelectedIds: string[];
};

type MoveInteraction = {
  mode: "move";
  start: GridCell;
  original: Record<string, Pick<StudioBlock, "x" | "y" | "w" | "h">>;
  blockIds: string[];
  rootIds: string[];
  altCycleIds?: string[];
};

type ResizeInteraction = {
  mode: "resize";
  start: GridCell;
  original: Pick<StudioBlock, "x" | "y" | "w" | "h">;
  blockId: string;
  handle: Handle;
};

type UnionEdgeInteraction = {
  mode: "union-edge";
  blockId: string;
  run: UnionBoundaryRun;
  originalCells: GridCell[];
  startNormal: number;
};

type ArrowEndpointInteraction = {
  mode: "arrow-endpoint";
  blockId: string;
  endpoint: "start" | "end";
  originalPoints: GridCell[];
};

type ArrowSegmentInteraction = {
  mode: "arrow-segment";
  blockId: string;
  segmentIndex: number;
  originalPoints: GridCell[];
  startNormal: number;
};

type Interaction =
  | DrawInteraction
  | MarqueeInteraction
  | MoveInteraction
  | ResizeInteraction
  | UnionEdgeInteraction
  | ArrowEndpointInteraction
  | ArrowSegmentInteraction;

type PenDraft = {
  vertices: GridCell[];
  hover?: GridCell;
};

const STORAGE_KEY = "inlay-studio-project-v1";
const LEGACY_STORAGE_KEY = "gridcraft-studio-project-v1";
const SCREEN_INTENT_LIMIT = 600;
// Keep this synchronized with the documented compact-shell media query in globals.css.
const COMPACT_VIEWPORT_MAX = 900;
const DEFAULT_GRID: GridSettings = {
  columns: 15,
  rows: 17,
  cellSize: 52,
  gap: 2,
  width: 780,
  height: 920,
  visible: true,
};
const COLORS = ["#2e2c28", "#b26b32", "#526d62", "#65718a", "#9b5d5d", "#d9c6a5"];
const BLOCK_KINDS: BlockKind[] = [
  "plain",
  "container",
  "header",
  "navigation",
  "main",
  "aside",
  "footer",
  "card",
  "heading",
  "paragraph",
  "image",
  "video",
  "button",
  "input",
  "textarea",
  "select",
  "slider",
  "progress",
  "divider",
  "compound",
];
const BLOCK_ELEMENT_GROUPS: Array<{
  label: string;
  options: Array<{ kind: BlockKind; label: string }>;
}> = [
  {
    label: "Content",
    options: [
      { kind: "heading", label: "h2 · heading" },
      { kind: "paragraph", label: "p · paragraph" },
      { kind: "image", label: "img · image" },
      { kind: "video", label: "video" },
    ],
  },
  {
    label: "Controls",
    options: [
      { kind: "button", label: "button" },
      { kind: "input", label: "input · text" },
      { kind: "textarea", label: "textarea" },
      { kind: "select", label: "select" },
      { kind: "slider", label: "input · range" },
      { kind: "progress", label: "progress" },
    ],
  },
  {
    label: "Other",
    options: [{ kind: "divider", label: "hr · divider" }],
  },
];
const LEGACY_LAYOUT_KINDS = new Set<BlockKind>([
  "container",
  "card",
  "header",
  "navigation",
  "main",
  "aside",
  "footer",
]);
const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const TEXT_ANCHORS: TextAnchor[] = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
];
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const SCREEN_PRESETS = [
  { label: "Desktop", width: 1200, height: 820 },
  { label: "Tablet", width: 820, height: 1040 },
  { label: "Mobile", width: 390, height: 844 },
  { label: "Square", width: 800, height: 800 },
];
const TOOL_META: Array<{ id: Tool; symbol: string; label: string; shortcut: string }> = [
  { id: "select", symbol: "↖", label: "Select", shortcut: "V" },
  { id: "block", symbol: "□", label: "Block", shortcut: "B" },
  { id: "text", symbol: "T", label: "Text", shortcut: "T" },
  { id: "arrow", symbol: "↗", label: "Arrow", shortcut: "A" },
  { id: "pen", symbol: "⌁", label: "Pen", shortcut: "P" },
];

const TOOL_INSTRUCTIONS: Record<Tool, string> = {
  select: "Click to select · Shift-click for multiple · Drag to move",
  block: "Drag across cells to draw a block",
  text: "Drag to place text, then edit it in the inspector",
  arrow: "Drag between cells to connect · Pull a segment to add a bend",
  pen: "Click grid corners, then click the first point to close",
};

let idCounter = 0;
const makeId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(idCounter += 1).toString(36)}`;

const makeInitialProject = (): ProjectState => {
  // The initial document is rendered on both the server and client, so its
  // identity must be deterministic to avoid a hydration mismatch. IDs created
  // after hydration still use makeId().
  const screenId = "screen-home";
  return {
    activeScreenId: screenId,
    screens: [
      {
        id: screenId,
        name: "Homepage",
        intent: "",
        blocks: [],
        grid: { ...DEFAULT_GRID },
      },
    ],
  };
};

const cloneProject = (project: ProjectState): ProjectState =>
  JSON.parse(JSON.stringify(project)) as ProjectState;

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, value));

const rectContains = (outer: StudioBlock, inner: StudioBlock) =>
  outer.id !== inner.id &&
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.w >= inner.x + inner.w &&
  outer.y + outer.h >= inner.y + inner.h &&
  (outer.x < inner.x ||
    outer.y < inner.y ||
    outer.x + outer.w > inner.x + inner.w ||
    outer.y + outer.h > inner.y + inner.h);

const blockArea = (block: StudioBlock) => block.w * block.h;
const isResizableBlock = (block: StudioBlock) =>
  block.tool === "text" || (block.tool === "block" && block.kind !== "compound");
const blockCanContainChildren = (block: StudioBlock) =>
  block.tool === "block" && block.kind === "plain";

function blockHtmlTag(kind: BlockKind) {
  const tags: Partial<Record<BlockKind, string>> = {
    plain: "div",
    container: "section",
    card: "article",
    header: "header",
    navigation: "nav",
    main: "main",
    aside: "aside",
    footer: "footer",
    heading: "h2",
    paragraph: "p",
    image: "img",
    video: "video",
    button: "button",
    input: "input",
    textarea: "textarea",
    select: "select",
    slider: "input",
    progress: "progress",
    divider: "hr",
  };
  return tags[kind] ?? "div";
}

function normalizeSemanticHierarchy(blocks: StudioBlock[]) {
  const canonicalKinds = blocks.map((block) => {
    if (block.tool !== "block" || !LEGACY_LAYOUT_KINDS.has(block.kind)) {
      return block;
    }
    return { ...block, kind: "plain" as const };
  });
  const byId = new Map(canonicalKinds.map((block) => [block.id, block]));
  return canonicalKinds.map((block) => {
    const parent = block.parentId ? byId.get(block.parentId) : undefined;
    return parent && !blockCanContainChildren(parent)
      ? { ...block, parentId: undefined }
      : block;
  });
}

export function applySemanticBlockKind(
  blocks: StudioBlock[],
  selectedIds: string[],
  kind: BlockKind,
) {
  const selected = new Set(selectedIds);
  const changed = blocks.map((block) =>
    selected.has(block.id) && block.tool === "block"
      ? { ...block, kind }
      : block,
  );
  const detachedLeaves = changed.map((block) =>
    block.parentId &&
    selected.has(block.parentId) &&
    kind !== "plain"
      ? { ...block, parentId: undefined }
      : block,
  );
  return normalizeSemanticHierarchy(detachedLeaves);
}

const normalizeRect = (a: GridCell, b: GridCell) => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.abs(b.x - a.x) + 1,
    h: Math.abs(b.y - a.y) + 1,
  };
};

export function blockIdsIntersectingRect(
  blocks: Array<Pick<StudioBlock, "id" | "x" | "y" | "w" | "h">>,
  rect: { x: number; y: number; w: number; h: number },
) {
  return blocks
    .filter(
      (block) =>
        block.x < rect.x + rect.w &&
        block.x + block.w > rect.x &&
        block.y < rect.y + rect.h &&
        block.y + block.h > rect.y,
    )
    .map((block) => block.id);
}

const safeFilename = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "wireframe";

export function buildAgentHandoffNote(screen: StudioScreen): string {
  const filename = `${safeFilename(screen.name)}.html`;
  const intent = screen.intent?.trim();
  return [
    `Use the attached ${filename} as the structural source of truth for ${screen.name}.`,
    intent ? `Screen intent: ${intent}` : "Infer the screen's purpose from its labels and semantic elements.",
    "Preserve the hierarchy, element roles, ordering, and relative geometry.",
    "The wireframe styling is illustrative, not the final visual design; translate it into the target product's design system.",
  ].join("\n");
}

const isTypingTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return Boolean(
    element &&
      (element.tagName === "INPUT" ||
        element.tagName === "TEXTAREA" ||
        element.tagName === "SELECT" ||
        element.isContentEditable),
  );
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const safeCssColor = (value: string, fallback: string) =>
  /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

const isFiniteInteger = (value: unknown, minimum = 0) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  Number.isInteger(value) &&
  value >= minimum;

export function isStoredProject(value: unknown): value is ProjectState {
  if (!value || typeof value !== "object") return false;
  const project = value as Partial<ProjectState>;
  if (
    !Array.isArray(project.screens) ||
    project.screens.length === 0 ||
    typeof project.activeScreenId !== "string"
  ) {
    return false;
  }
  const screenIds = new Set<unknown>(project.screens.map((screen) => screen?.id));
  if (screenIds.size !== project.screens.length || screenIds.has(undefined)) {
    return false;
  }
  return (
    project.screens.some((screen) => screen?.id === project.activeScreenId) &&
    project.screens.every((screen) => {
      if (
        !screen ||
        typeof screen.id !== "string" ||
        typeof screen.name !== "string" ||
        (screen.intent !== undefined &&
          (typeof screen.intent !== "string" ||
            screen.intent.length > SCREEN_INTENT_LIMIT)) ||
        !Array.isArray(screen.blocks) ||
        !screen.grid ||
        !isFiniteInteger(screen.grid.columns, 1) ||
        screen.grid.columns > 96 ||
        !isFiniteInteger(screen.grid.rows, 1) ||
        screen.grid.rows > 96 ||
        (screen.grid.cellSize !== undefined &&
          (!isFiniteInteger(screen.grid.cellSize, 16) ||
            screen.grid.cellSize > 128)) ||
        !isFiniteInteger(screen.grid.gap) ||
        screen.grid.gap > 16 ||
        !isFiniteInteger(screen.grid.width, 240) ||
        screen.grid.width > 1920 ||
        !isFiniteInteger(screen.grid.height, 240) ||
        screen.grid.height > 1920 ||
        typeof screen.grid.visible !== "boolean"
      ) {
        return false;
      }
      const ids = new Set<unknown>(screen.blocks.map((block) => block?.id));
      if (
        screen.blocks.length > 2000 ||
        ids.size !== screen.blocks.length ||
        ids.has(undefined)
      ) {
        return false;
      }
      const blocksValid = screen.blocks.every(
        (block) => {
          if (
            !block ||
            typeof block.id !== "string" ||
            !isFiniteInteger(block.x) ||
            !isFiniteInteger(block.y) ||
            !isFiniteInteger(block.w, 1) ||
            !isFiniteInteger(block.h, 1) ||
            block.x + block.w > screen.grid.columns ||
            block.y + block.h > screen.grid.rows ||
            !["block", "text", "arrow", "pen"].includes(block.tool) ||
            !BLOCK_KINDS.includes(block.kind) ||
            typeof block.label !== "string" ||
            !/^#[0-9a-f]{6}$/i.test(block.color) ||
            !/^#[0-9a-f]{6}$/i.test(block.borderColor) ||
            typeof block.opacity !== "number" ||
            !Number.isFinite(block.opacity) ||
            block.opacity < 5 ||
            block.opacity > 100 ||
            typeof block.borderWidth !== "number" ||
            !Number.isFinite(block.borderWidth) ||
            block.borderWidth < 0 ||
            block.borderWidth > 8 ||
            typeof block.radius !== "number" ||
            !Number.isFinite(block.radius) ||
            block.radius < 0 ||
            block.radius > 24 ||
            (block.parentId !== undefined &&
              (typeof block.parentId !== "string" ||
                block.parentId === block.id ||
                !ids.has(block.parentId)))
          ) {
            return false;
          }
          const validCells = (cells: unknown) =>
            cells === undefined ||
            (Array.isArray(cells) &&
              cells.length <= 2000 &&
              cells.every(
                (cell) =>
                  cell &&
                  typeof cell === "object" &&
                  isFiniteInteger((cell as GridCell).x) &&
                  isFiniteInteger((cell as GridCell).y) &&
                  (cell as GridCell).x <=
                    (block.tool === "pen" && block.pointSpace === "vertices"
                      ? block.w
                      : block.w - 1) &&
                  (cell as GridCell).y <=
                    (block.tool === "pen" && block.pointSpace === "vertices"
                      ? block.h
                      : block.h - 1),
              ));
          const validTextOptions =
            (block.textAnchor === undefined || TEXT_ANCHORS.includes(block.textAnchor)) &&
            (block.textAlign === undefined ||
              ["left", "center", "right"].includes(block.textAlign)) &&
            (block.textWeight === undefined ||
              ["regular", "bold"].includes(block.textWeight)) &&
            (block.textWrap === undefined || typeof block.textWrap === "boolean");
          const validArrowOptions =
            (block.arrowStartAnchor === undefined ||
              TEXT_ANCHORS.includes(block.arrowStartAnchor)) &&
            (block.arrowEndAnchor === undefined ||
              TEXT_ANCHORS.includes(block.arrowEndAnchor));
          const validPointSpace =
            block.pointSpace === undefined ||
            block.pointSpace === "cells" ||
            (block.tool === "pen" && block.pointSpace === "vertices");
          const validToolGeometry =
            block.tool === "pen" && Boolean(block.unionCells?.length)
              ? true
              : specializedPointsAreValid(block.tool, block.points);
          return (
            validCells(block.points) &&
            validCells(block.unionCells) &&
            validTextOptions &&
            validArrowOptions &&
            validPointSpace &&
            validToolGeometry
          );
        },
      );
      if (!blocksValid) return false;
      return screen.blocks.every((block) => {
        const ancestry = new Set<string>([block.id]);
        let parentId = block.parentId;
        while (parentId) {
          if (ancestry.has(parentId)) return false;
          ancestry.add(parentId);
          parentId = screen.blocks.find((candidate) => candidate.id === parentId)?.parentId;
        }
        const parent = block.parentId
          ? screen.blocks.find((candidate) => candidate.id === block.parentId)
          : undefined;
        return !parent || rectContains(parent, block);
      });
    })
  );
}

function remapBlocksToGrid(
  blocks: StudioBlock[],
  fromColumns: number,
  fromRows: number,
  toColumns: number,
  toRows: number,
): StudioBlock[] {
  const scaleX = toColumns / fromColumns;
  const scaleY = toRows / fromRows;
  const remapped = blocks.map((block) => {
    const minimumWidth = block.tool === "arrow" || block.tool === "pen" ? 2 : 1;
    const minimumHeight = block.tool === "arrow" || block.tool === "pen" ? 2 : 1;
    const x = clamp(
      Math.round(block.x * scaleX),
      0,
      toColumns - minimumWidth,
    );
    const y = clamp(
      Math.round(block.y * scaleY),
      0,
      toRows - minimumHeight,
    );
    const w = clamp(
      Math.max(minimumWidth, Math.round(block.w * scaleX)),
      minimumWidth,
      toColumns - x,
    );
    const h = clamp(
      Math.max(minimumHeight, Math.round(block.h * scaleY)),
      minimumHeight,
      toRows - y,
    );
    const pointScaleX = w / block.w;
    const pointScaleY = h / block.h;
    const unionCells = block.unionCells
      ? [
          ...new Map(
            block.unionCells
              .flatMap((cell) => {
                const startX = clamp(
                  Math.floor(cell.x * pointScaleX),
                  0,
                  w - 1,
                );
                const endX = clamp(
                  Math.ceil((cell.x + 1) * pointScaleX) - 1,
                  startX,
                  w - 1,
                );
                const startY = clamp(
                  Math.floor(cell.y * pointScaleY),
                  0,
                  h - 1,
                );
                const endY = clamp(
                  Math.ceil((cell.y + 1) * pointScaleY) - 1,
                  startY,
                  h - 1,
                );
                const cells: GridCell[] = [];
                for (let cellY = startY; cellY <= endY; cellY += 1) {
                  for (let cellX = startX; cellX <= endX; cellX += 1) {
                    cells.push({ x: cellX, y: cellY });
                  }
                }
                return cells;
              })
              .map((cell) => [`${cell.x}:${cell.y}`, cell] as const),
          ).values(),
        ]
      : undefined;
    const points =
      block.tool === "pen" && unionCells?.length
        ? undefined
        : normalizeSpecializedPoints(
            block.tool,
            block.points?.map((point) => ({
              x: clamp(
                Math.round(point.x * pointScaleX),
                0,
                block.tool === "pen" && block.pointSpace === "vertices"
                  ? w
                  : w - 1,
              ),
              y: clamp(
                Math.round(point.y * pointScaleY),
                0,
                block.tool === "pen" && block.pointSpace === "vertices"
                  ? h
                  : h - 1,
              ),
            })),
            w,
            h,
            block.pointSpace,
          );
    return { ...block, x, y, w, h, points, unionCells };
  });

  const byId = new Map(remapped.map((block) => [block.id, block]));
  for (let pass = 0; pass < remapped.length; pass += 1) {
    let changed = false;
    remapped.forEach((block, index) => {
      const parent = block.parentId ? byId.get(block.parentId) : undefined;
      if (!parent) return;
      const w = Math.min(block.w, parent.w);
      const h = Math.min(block.h, parent.h);
      const x = clamp(block.x, parent.x, parent.x + parent.w - w);
      const y = clamp(block.y, parent.y, parent.y + parent.h - h);
      if (x !== block.x || y !== block.y || w !== block.w || h !== block.h) {
        const repaired = {
          ...block,
          x,
          y,
          w,
          h,
          points:
            block.tool === "pen" && block.unionCells?.length
              ? undefined
              : normalizeSpecializedPoints(
                  block.tool,
                  block.points?.map((point) => ({
                    x: clamp(point.x, 0, block.pointSpace === "vertices" ? w : w - 1),
                    y: clamp(point.y, 0, block.pointSpace === "vertices" ? h : h - 1),
                  })),
                  w,
                  h,
                  block.pointSpace,
                ),
          unionCells: block.unionCells?.filter(
            (cell) => cell.x < w && cell.y < h,
          ),
        };
        remapped[index] = repaired;
        byId.set(repaired.id, repaired);
        changed = true;
      }
    });
    if (!changed) break;
  }
  return remapped;
}

export function normalizeProjectGrids(project: ProjectState): ProjectState {
  return {
    ...project,
    screens: project.screens.map((screen) => {
      const inferredCellSize =
        screen.grid.cellSize ??
        Math.floor(
          Math.min(
            screen.grid.width / screen.grid.columns,
            screen.grid.height / screen.grid.rows,
          ),
        );
      const cellSize = clamp(inferredCellSize, 24, 64);
      const counts = gridCountsForCellSize(
        screen.grid.width,
        screen.grid.height,
        cellSize,
      );
      const gridChanged =
        counts.columns !== screen.grid.columns ||
        counts.rows !== screen.grid.rows;
      const remappedBlocks = gridChanged
        ? remapBlocksToGrid(
            screen.blocks,
            screen.grid.columns,
            screen.grid.rows,
            counts.columns,
            counts.rows,
          )
        : screen.blocks;
      const normalizedBlocks = remappedBlocks.map((block) => {
        if (block.tool === "arrow") {
          return {
            ...block,
            arrowStartAnchor: "center" as const,
            arrowEndAnchor: "center" as const,
            borderWidth: clamp(block.borderWidth, 1, 8),
          };
        }
        if (
          block.tool !== "pen" ||
          block.unionCells?.length ||
          !block.points?.length
        ) {
          return block;
        }
        try {
          const absoluteVertices = block.points.reduce<GridCell[]>(
            (path, point) =>
              extendOrthogonalPath(path, {
                x: block.x + point.x,
                y: block.y + point.y,
              }),
            [],
          );
          const closed = extendOrthogonalPath(
            absoluteVertices,
            absoluteVertices[0],
          );
          const validation = validatePolygon(closed);
          if (!validation.valid) return block;
          const occupied = normalizeCells(
            rasterizeOrthogonalPolygon(validation.vertices),
          );
          return {
            ...block,
            x: occupied.frame.x,
            y: occupied.frame.y,
            w: occupied.frame.width,
            h: occupied.frame.height,
            points: validation.vertices.map((point) => ({
              x: point.x - occupied.frame.x,
              y: point.y - occupied.frame.y,
            })),
            pointSpace: "vertices" as const,
            unionCells: occupied.relativeCells,
          };
        } catch {
          return block;
        }
      });
      return {
        ...screen,
        intent: screen.intent ?? "",
        grid: {
          ...screen.grid,
          ...counts,
        },
        blocks: normalizeSemanticHierarchy(normalizedBlocks),
      };
    }),
  };
}

function getDescendantIds(screen: StudioScreen, rootId: string): Set<string> {
  const descendants = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    screen.blocks.forEach((block) => {
      if (
        block.parentId &&
        (block.parentId === rootId || descendants.has(block.parentId)) &&
        !descendants.has(block.id)
      ) {
        descendants.add(block.id);
        changed = true;
      }
    });
  }
  return descendants;
}

function selectedRootIds(screen: StudioScreen, selectedIds: string[]): string[] {
  const selected = new Set(selectedIds);
  return selectedIds.filter((id) => {
    let parentId = screen.blocks.find((block) => block.id === id)?.parentId;
    while (parentId) {
      if (selected.has(parentId)) return false;
      parentId = screen.blocks.find((block) => block.id === parentId)?.parentId;
    }
    return screen.blocks.some((block) => block.id === id);
  });
}

function movingIdsForRoots(screen: StudioScreen, rootIds: string[]): Set<string> {
  const moving = new Set(rootIds);
  rootIds.forEach((id) => {
    getDescendantIds(screen, id).forEach((descendantId) => moving.add(descendantId));
  });
  return moving;
}

export function nudgeBlocksWithinGrid(
  screen: StudioScreen,
  selectedIds: string[],
  dx: number,
  dy: number,
): StudioScreen {
  const rootIds = selectedRootIds(screen, selectedIds);
  const movingIds = movingIdsForRoots(screen, rootIds);
  const movingBlocks = screen.blocks.filter((block) => movingIds.has(block.id));
  if (!movingBlocks.length) return screen;

  const safeDx = clamp(
    dx,
    -Math.min(...movingBlocks.map((block) => block.x)),
    Math.min(
      ...movingBlocks.map(
        (block) => screen.grid.columns - block.x - block.w,
      ),
    ),
  );
  const safeDy = clamp(
    dy,
    -Math.min(...movingBlocks.map((block) => block.y)),
    Math.min(
      ...movingBlocks.map(
        (block) => screen.grid.rows - block.y - block.h,
      ),
    ),
  );
  const movedBlocks = screen.blocks.map((block) =>
    movingIds.has(block.id)
      ? { ...block, x: block.x + safeDx, y: block.y + safeDy }
      : block,
  );
  const movedScreen = { ...screen, blocks: movedBlocks };
  const reparented = movedBlocks.map((block) => {
    if (!rootIds.includes(block.id)) return block;
    const descendants = getDescendantIds(movedScreen, block.id);
    const parent =
      block.tool === "arrow"
        ? undefined
        : movedBlocks
            .filter(
              (candidate) =>
                !descendants.has(candidate.id) &&
                !movingIds.has(candidate.id) &&
                blockCanContainChildren(candidate) &&
                rectContains(candidate, block),
            )
            .sort((a, b) => blockArea(a) - blockArea(b))[0];
    return { ...block, parentId: parent?.id };
  });
  return { ...screen, blocks: normalizeSemanticHierarchy(reparented) };
}

export function resizeBlockByDeltaWithinParent(
  screen: StudioScreen,
  blockId: string,
  dw: number,
  dh: number,
): StudioScreen {
  const current = screen.blocks.find((block) => block.id === blockId);
  if (!current || !isResizableBlock(current)) return screen;
  const descendants = getDescendantIds(screen, current.id);
  const childBlocks = screen.blocks.filter((block) => descendants.has(block.id));
  const parent = current.parentId
    ? screen.blocks.find((block) => block.id === current.parentId)
    : undefined;
  const minimumWidth = childBlocks.length
    ? Math.max(...childBlocks.map((block) => block.x + block.w)) - current.x
    : 1;
  const minimumHeight = childBlocks.length
    ? Math.max(...childBlocks.map((block) => block.y + block.h)) - current.y
    : 1;
  const maximumRight = parent
    ? parent.x + parent.w
    : screen.grid.columns;
  const maximumBottom = parent
    ? parent.y + parent.h
    : screen.grid.rows;
  return {
    ...screen,
    blocks: screen.blocks.map((block) =>
      block.id === current.id
        ? {
            ...block,
            w: clamp(
              block.w + dw,
              Math.max(1, minimumWidth),
              maximumRight - block.x,
            ),
            h: clamp(
              block.h + dh,
              Math.max(1, minimumHeight),
              maximumBottom - block.y,
            ),
          }
        : block,
    ),
  };
}

export function resizeBlockFromAnchorWithinParent(
  screen: StudioScreen,
  blockId: string,
  original: Pick<StudioBlock, "x" | "y" | "w" | "h">,
  handle: Handle,
  dx: number,
  dy: number,
): StudioScreen {
  const current = screen.blocks.find((block) => block.id === blockId);
  if (!current || !isResizableBlock(current)) return screen;
  const parent = current.parentId
    ? screen.blocks.find((block) => block.id === current.parentId)
    : undefined;
  const descendantIds = getDescendantIds(screen, blockId);
  const descendants = screen.blocks.filter((block) => descendantIds.has(block.id));
  let left = original.x;
  let top = original.y;
  let right = original.x + original.w;
  let bottom = original.y + original.h;
  const minimumChildX = descendants.length
    ? Math.min(...descendants.map((block) => block.x))
    : right - 1;
  const minimumChildY = descendants.length
    ? Math.min(...descendants.map((block) => block.y))
    : bottom - 1;
  const maximumChildRight = descendants.length
    ? Math.max(...descendants.map((block) => block.x + block.w))
    : left + 1;
  const maximumChildBottom = descendants.length
    ? Math.max(...descendants.map((block) => block.y + block.h))
    : top + 1;
  const minimumLeft = parent?.x ?? 0;
  const minimumTop = parent?.y ?? 0;
  const maximumRight = parent
    ? parent.x + parent.w
    : screen.grid.columns;
  const maximumBottom = parent
    ? parent.y + parent.h
    : screen.grid.rows;

  if (handle.includes("w")) {
    left = clamp(
      original.x + dx,
      minimumLeft,
      Math.min(right - 1, minimumChildX),
    );
  }
  if (handle.includes("e")) {
    right = clamp(
      original.x + original.w + dx,
      Math.max(left + 1, maximumChildRight),
      maximumRight,
    );
  }
  if (handle.includes("n")) {
    top = clamp(
      original.y + dy,
      minimumTop,
      Math.min(bottom - 1, minimumChildY),
    );
  }
  if (handle.includes("s")) {
    bottom = clamp(
      original.y + original.h + dy,
      Math.max(top + 1, maximumChildBottom),
      maximumBottom,
    );
  }
  return {
    ...screen,
    blocks: screen.blocks.map((block) =>
      block.id === blockId
        ? { ...block, x: left, y: top, w: right - left, h: bottom - top }
        : block,
    ),
  };
}

const preferredDuplicateOffset = (minimum: number, maximum: number) =>
  maximum >= 1 ? 1 : minimum <= -1 ? -1 : 0;

export function duplicateBlocksWithinBounds(
  screen: StudioScreen,
  selectedIds: string[],
  createId: () => string,
): { screen: StudioScreen; copiedIds: string[] } {
  const rootIds = selectedRootIds(screen, selectedIds);
  const sourceIds = movingIdsForRoots(screen, rootIds);
  const sourceBlocks = screen.blocks.filter((block) => sourceIds.has(block.id));
  if (!sourceBlocks.length) return { screen, copiedIds: [] };

  let minimumDx = Math.max(...sourceBlocks.map((block) => -block.x));
  let maximumDx = Math.min(
    ...sourceBlocks.map(
      (block) => screen.grid.columns - block.x - block.w,
    ),
  );
  let minimumDy = Math.max(...sourceBlocks.map((block) => -block.y));
  let maximumDy = Math.min(
    ...sourceBlocks.map(
      (block) => screen.grid.rows - block.y - block.h,
    ),
  );
  rootIds.forEach((id) => {
    const root = screen.blocks.find((block) => block.id === id);
    const parent = root?.parentId
      ? screen.blocks.find((block) => block.id === root.parentId)
      : undefined;
    if (!root || !parent || sourceIds.has(parent.id)) return;
    minimumDx = Math.max(minimumDx, parent.x - root.x);
    maximumDx = Math.min(
      maximumDx,
      parent.x + parent.w - root.x - root.w,
    );
    minimumDy = Math.max(minimumDy, parent.y - root.y);
    maximumDy = Math.min(
      maximumDy,
      parent.y + parent.h - root.y - root.h,
    );
  });
  const offsetX = preferredDuplicateOffset(minimumDx, maximumDx);
  const offsetY = preferredDuplicateOffset(minimumDy, maximumDy);
  const idMap = new Map<string, string>();
  sourceBlocks.forEach((block) => idMap.set(block.id, createId()));
  const copies = sourceBlocks.map((block) => ({
    ...block,
    id: idMap.get(block.id) as string,
    x: block.x + offsetX,
    y: block.y + offsetY,
    parentId: block.parentId
      ? idMap.get(block.parentId) ?? block.parentId
      : undefined,
  }));
  return {
    screen: {
      ...screen,
      blocks: normalizeSemanticHierarchy([...screen.blocks, ...copies]),
    },
    copiedIds: copies.map((block) => block.id),
  };
}

export function gridCellFromPosition(
  position: { x: number; y: number },
  columns: number,
  rows: number,
): GridCell {
  return {
    x: clamp(Math.floor(position.x), 0, columns - 1),
    y: clamp(Math.floor(position.y), 0, rows - 1),
  };
}

export function gridVertexFromPosition(
  position: { x: number; y: number },
  columns: number,
  rows: number,
): GridCell {
  return {
    x: clamp(Math.round(position.x), 0, columns),
    y: clamp(Math.round(position.y), 0, rows),
  };
}

export function resizeAnchorForBlock(
  block: Pick<StudioBlock, "x" | "y" | "w" | "h">,
  handle: Handle,
): GridCell {
  return {
    x: handle.includes("w")
      ? block.x
      : handle.includes("e")
        ? block.x + block.w
        : block.x,
    y: handle.includes("n")
      ? block.y
      : handle.includes("s")
        ? block.y + block.h
        : block.y,
  };
}

function polygonArea(points: GridCell[]): number {
  if (points.length < 3) return 0;
  return Math.abs(
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2,
  );
}

function polygonSelfIntersects(points: GridCell[]): boolean {
  if (points.length < 4) return false;
  const orientation = (a: GridCell, b: GridCell, c: GridCell) =>
    Math.sign((b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y));
  const intersects = (
    a: GridCell,
    b: GridCell,
    c: GridCell,
    d: GridCell,
  ) => orientation(a, b, c) !== orientation(a, b, d) &&
    orientation(c, d, a) !== orientation(c, d, b);
  for (let first = 0; first < points.length; first += 1) {
    const firstNext = (first + 1) % points.length;
    for (let second = first + 1; second < points.length; second += 1) {
      const secondNext = (second + 1) % points.length;
      if (
        first === second ||
        firstNext === second ||
        secondNext === first
      ) {
        continue;
      }
      if (
        intersects(
          points[first],
          points[firstNext],
          points[second],
          points[secondNext],
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

function specializedPointsAreValid(
  tool: StudioBlock["tool"],
  points: unknown,
): boolean {
  if (tool !== "arrow" && tool !== "pen") return true;
  if (
    !Array.isArray(points) ||
    points.some(
      (point) =>
        !point ||
        typeof point !== "object" ||
        !isFiniteInteger((point as GridCell).x) ||
        !isFiniteInteger((point as GridCell).y),
    )
  ) {
    return false;
  }
  const cells = points as GridCell[];
  if (tool === "arrow") {
    return (
      cells.length >= 2 &&
      cells.length <= 64 &&
      cells.every(
        (point, index) =>
          index === 0 ||
          ((point.x !== cells[index - 1].x ||
            point.y !== cells[index - 1].y) &&
            (point.x === cells[index - 1].x ||
              point.y === cells[index - 1].y)),
      ) &&
      (cells[0].x !== cells[cells.length - 1].x ||
        cells[0].y !== cells[cells.length - 1].y)
    );
  }
  return (
    cells.length >= 3 &&
    cells.length <= 2000 &&
    new Set(cells.map((point) => `${point.x}:${point.y}`)).size >= 3 &&
    polygonArea(cells) >= 0.5 &&
    !polygonSelfIntersects(cells)
  );
}

export function normalizeSpecializedPoints(
  tool: StudioBlock["tool"],
  points: GridCell[] | undefined,
  width: number,
  height: number,
  pointSpace: StudioBlock["pointSpace"] = "cells",
): GridCell[] | undefined {
  if (!points || (tool !== "arrow" && tool !== "pen")) return points;
  const maximumX = tool === "pen" && pointSpace === "vertices" ? width : width - 1;
  const maximumY = tool === "pen" && pointSpace === "vertices" ? height : height - 1;
  const clamped = points.map((point) => ({
    x: clamp(point.x, 0, maximumX),
    y: clamp(point.y, 0, maximumY),
  }));
  if (specializedPointsAreValid(tool, clamped)) return clamped;
  if (tool === "arrow") {
    return [
      { x: 0, y: 0 },
      { x: Math.max(1, width - 1), y: 0 },
      { x: Math.max(1, width - 1), y: Math.max(1, height - 1) },
    ];
  }
  if (pointSpace === "vertices") {
    return [
      { x: 0, y: height },
      { x: width, y: 0 },
      { x: width, y: height },
    ];
  }
  return [
    { x: 0, y: Math.max(1, height - 1) },
    { x: Math.max(1, width - 1), y: 0 },
    { x: Math.max(1, width - 1), y: Math.max(1, height - 1) },
  ];
}

function unionCellsAreConnected(cells: Set<string>): boolean {
  const first = cells.values().next().value as string | undefined;
  if (!first) return false;
  const visited = new Set<string>([first]);
  const queue = [first];
  while (queue.length) {
    const current = queue.shift() as string;
    const [x, y] = current.split(":").map(Number);
    [`${x - 1}:${y}`, `${x + 1}:${y}`, `${x}:${y - 1}`, `${x}:${y + 1}`].forEach(
      (neighbor) => {
        if (cells.has(neighbor) && !visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      },
    );
  }
  return visited.size === cells.size;
}

function unionCellsContainHole(
  cells: Set<string>,
  width: number,
  height: number,
): boolean {
  const exterior = new Set<string>();
  const queue: string[] = [];
  for (let x = -1; x <= width; x += 1) {
    queue.push(`${x}:-1`, `${x}:${height}`);
  }
  for (let y = 0; y < height; y += 1) {
    queue.push(`-1:${y}`, `${width}:${y}`);
  }
  while (queue.length) {
    const current = queue.shift() as string;
    if (exterior.has(current)) continue;
    const [x, y] = current.split(":").map(Number);
    if (x < -1 || y < -1 || x > width || y > height || cells.has(current)) continue;
    exterior.add(current);
    queue.push(`${x - 1}:${y}`, `${x + 1}:${y}`, `${x}:${y - 1}`, `${x}:${y + 1}`);
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const key = `${x}:${y}`;
      if (!cells.has(key) && !exterior.has(key)) return true;
    }
  }
  return false;
}

export function evaluateUnionReadiness(
  screen: StudioScreen,
  blocks: StudioBlock[],
): { allowed: boolean; reason: string } {
  if (blocks.length < 2) {
    return { allowed: false, reason: "Select two or more blocks" };
  }
  if (blocks.some((block) => block.tool !== "block")) {
    return { allowed: false, reason: "Union works with blocks only" };
  }
  if (
    new Set(blocks.map((block) => block.parentId ?? "__top_level__")).size !== 1
  ) {
    return { allowed: false, reason: "Blocks must be on the same nesting level" };
  }
  if (blocks.some((block) => getDescendantIds(screen, block.id).size > 0)) {
    return { allowed: false, reason: "Nested children must be removed first" };
  }
  const left = Math.min(...blocks.map((block) => block.x));
  const top = Math.min(...blocks.map((block) => block.y));
  const right = Math.max(...blocks.map((block) => block.x + block.w));
  const bottom = Math.max(...blocks.map((block) => block.y + block.h));
  const occupied = new Set<string>();
  blocks.forEach((block) => {
    if (block.kind === "compound" && block.unionCells?.length) {
      block.unionCells.forEach((cell) => {
        occupied.add(`${block.x + cell.x - left}:${block.y + cell.y - top}`);
      });
      return;
    }
    for (let x = block.x; x < block.x + block.w; x += 1) {
      for (let y = block.y; y < block.y + block.h; y += 1) {
        occupied.add(`${x - left}:${y - top}`);
      }
    }
  });
  if (!unionCellsAreConnected(occupied)) {
    return { allowed: false, reason: "Blocks must touch or overlap" };
  }
  if (unionCellsContainHole(occupied, right - left, bottom - top)) {
    return { allowed: false, reason: "A union cannot enclose an empty hole" };
  }
  return { allowed: true, reason: "Connected blocks can become one outline" };
}

function exportSemanticBlock(
  block: StudioBlock,
  attributes: string,
  children: string,
) {
  const rawLabel = block.label || blockLabel(block);
  const label = escapeHtml(rawLabel);
  switch (block.kind) {
    case "plain":
      return `<div ${attributes} aria-label="${label}">${
        block.label
          ? `<span class="element-content">${escapeHtml(block.label)}</span>`
          : ""
      }${children}</div>`;
    case "button":
      return `<button type="button" ${attributes}>${label}</button>`;
    case "input":
      return `<input type="text" ${attributes} placeholder="${label}" aria-label="${label}">`;
    case "textarea":
      return `<textarea ${attributes} placeholder="Textarea" aria-label="${label}">${escapeHtml(block.label)}</textarea>`;
    case "select":
      return `<select ${attributes} aria-label="${label}"><option>${label}</option></select>`;
    case "slider":
      return `<input type="range" min="0" max="100" value="50" ${attributes} aria-label="${label}">`;
    case "progress":
      return `<progress max="100" value="50" ${attributes} aria-label="${label}">50%</progress>`;
    case "image":
      return `<img ${attributes} src="${TRANSPARENT_PIXEL}" alt="${label}">`;
    case "video":
      return `<video ${attributes} controls preload="none" aria-label="${label}"></video>`;
    case "heading":
      return `<h2 ${attributes}>${escapeHtml(block.label || "Heading")}</h2>`;
    case "paragraph":
      return `<p ${attributes}>${escapeHtml(block.label || "Paragraph text")}</p>`;
    case "divider":
      return `<hr ${attributes} aria-label="${label}">`;
    default:
      return `<div ${attributes} aria-label="${label}">${
        block.label
          ? `<span class="element-content">${escapeHtml(block.label)}</span>`
          : ""
      }${children}</div>`;
  }
}

function exportBlockMarkup(
  block: StudioBlock,
  screen: StudioScreen,
  childrenByParent: Map<string | undefined, StudioBlock[]>,
  parent?: StudioBlock,
): string {
  const metrics = squareGridMetrics(
    screen.grid.width,
    screen.grid.height,
    screen.grid.columns,
    screen.grid.rows,
    screen.grid.cellSize,
  );
  const exportGap = Math.min(
    screen.grid.gap,
    Math.max(0, metrics.cellSize - 1),
  );
  const visualRectFor = (item: StudioBlock) =>
    item.tool === "arrow" || item.kind === "compound" || item.unionCells?.length
      ? {
          x: metrics.offsetX + item.x * metrics.cellSize,
          y: metrics.offsetY + item.y * metrics.cellSize,
          width: item.w * metrics.cellSize,
          height: item.h * metrics.cellSize,
        }
      : insetRectGeometry(
          { x: item.x, y: item.y, width: item.w, height: item.h },
          metrics,
          exportGap,
        );
  const visualRect = visualRectFor(block);
  const parentRect = parent ? visualRectFor(parent) : { x: 0, y: 0 };
  const anchorStyle = textAnchorStyle(block.textAnchor);
  const style = [
    `left:${visualRect.x - parentRect.x}px`,
    `top:${visualRect.y - parentRect.y}px`,
    `width:${visualRect.width}px`,
    `height:${visualRect.height}px`,
    `--fill:${safeCssColor(block.color, "#d9c6a5")}`,
    `--ink:${contrastSafeInk(block.color)}`,
    `--stroke:${safeCssColor(block.borderColor, "#2e2c28")}`,
    `--opacity:${clamp(block.opacity, 5, 100) / 100}`,
    `--stroke-width:${clamp(block.borderWidth, block.tool === "arrow" ? 1 : 0, 8)}px`,
    `--radius:${clamp(block.radius, 0, 24)}px`,
    `z-index:${screen.blocks.indexOf(block) + 1}`,
    block.tool === "text" ? `align-items:${anchorStyle.alignItems}` : "",
    block.tool === "text" ? `justify-content:${anchorStyle.justifyContent}` : "",
    block.tool === "text" ? `text-align:${block.textAlign ?? "center"}` : "",
    block.tool === "text"
      ? `font-weight:${block.textWeight === "bold" ? 700 : 500}`
      : "",
    block.tool === "text"
      ? `white-space:${block.textWrap === false ? "nowrap" : "normal"}`
      : "",
  ].join(";");
  const points = block.points?.map((point) => `${point.x},${point.y}`).join(" ") ?? "";
  const unionCells =
    block.unionCells?.map((cell) => `${cell.x},${cell.y}`).join(" ") ?? "";
  const metadata = [
    `id="${escapeHtml(block.id)}"`,
    `data-grid-id="${escapeHtml(block.id)}"`,
    `data-grid-type="${escapeHtml(block.tool)}"`,
    `data-grid-kind="${escapeHtml(block.kind)}"`,
    `data-grid-x="${block.x}"`,
    `data-grid-y="${block.y}"`,
    `data-grid-width="${block.w}"`,
    `data-grid-height="${block.h}"`,
    `data-grid-z="${screen.blocks.indexOf(block)}"`,
    block.parentId ? `data-grid-parent="${escapeHtml(block.parentId)}"` : "",
    points ? `data-grid-points="${escapeHtml(points)}"` : "",
    block.pointSpace
      ? `data-grid-point-space="${escapeHtml(block.pointSpace)}"`
      : "",
    unionCells ? `data-grid-cells="${escapeHtml(unionCells)}"` : "",
    block.tool === "text"
      ? `data-text-anchor="${escapeHtml(block.textAnchor ?? "center")}"`
      : "",
    block.tool === "block" && block.kind !== "compound"
      ? `data-html-tag="${escapeHtml(blockHtmlTag(block.kind))}"`
      : "",
    block.tool === "block" && block.kind === "input"
      ? 'data-input-type="text"'
      : "",
    block.tool === "block" && block.kind === "slider"
      ? 'data-input-type="range"'
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  let visual = `<span class="block-label">${escapeHtml(blockLabel(block))}</span>`;
  if (
    (block.kind === "compound" || block.tool === "pen") &&
    block.unionCells?.length
  ) {
    const occupied = new Set(
      block.unionCells.map((cell) => `${cell.x}:${cell.y}`),
    );
    visual = `<span class="union-cells" aria-hidden="true">${block.unionCells
      .map((cell) => {
        const inset = exportGap / 2;
        const topExposed = !occupied.has(`${cell.x}:${cell.y - 1}`);
        const rightExposed = !occupied.has(`${cell.x + 1}:${cell.y}`);
        const bottomExposed = !occupied.has(`${cell.x}:${cell.y + 1}`);
        const leftExposed = !occupied.has(`${cell.x - 1}:${cell.y}`);
        const topInset = topExposed ? inset : 0;
        const rightInset = rightExposed ? inset : 0;
        const bottomInset = bottomExposed ? inset : 0;
        const leftInset = leftExposed ? inset : 0;
        return `<i style="left:${cell.x * metrics.cellSize + leftInset}px;top:${cell.y * metrics.cellSize + topInset}px;width:${metrics.cellSize - leftInset - rightInset}px;height:${metrics.cellSize - topInset - bottomInset}px;border-top-width:${topExposed ? "var(--stroke-width)" : 0};border-right-width:${rightExposed ? "var(--stroke-width)" : 0};border-bottom-width:${bottomExposed ? "var(--stroke-width)" : 0};border-left-width:${leftExposed ? "var(--stroke-width)" : 0};border-top-left-radius:${topExposed && leftExposed ? "var(--radius)" : 0};border-top-right-radius:${topExposed && rightExposed ? "var(--radius)" : 0};border-bottom-right-radius:${bottomExposed && rightExposed ? "var(--radius)" : 0};border-bottom-left-radius:${bottomExposed && leftExposed ? "var(--radius)" : 0}"></i>`;
      })
      .join("")}</span><span class="block-label">${escapeHtml(blockLabel(block))}</span>`;
  } else if (block.tool === "pen" && block.points?.length) {
    const polygon = block.points
      .map((point) => {
        const position = penPointPosition(block, point);
        return `${position.x},${position.y}`;
      })
      .join(" ");
    visual = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="pen-clip-${escapeHtml(block.id)}"><polygon points="${escapeHtml(polygon)}" /></clipPath></defs><polygon class="pen-polygon" points="${escapeHtml(polygon)}" clip-path="url(#pen-clip-${escapeHtml(block.id)})" /></svg>`;
  } else if (block.tool === "arrow") {
    const route = block.points?.length
      ? block.points
      : [
          { x: 0, y: 0 },
          { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
        ];
    const routePoints = arrowDisplayHalfRoute(route)
      .map(
        (point) =>
          `${(point.x2 / 2 / block.w) * 100},${(point.y2 / 2 / block.h) * 100}`,
      )
      .join(" ");
    visual = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="arrow-${escapeHtml(block.id)}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs><polyline points="${escapeHtml(routePoints)}" marker-end="url(#arrow-${escapeHtml(block.id)})" /></svg>${block.label ? `<span class="block-label">${escapeHtml(block.label)}</span>` : ""}`;
  }

  const children = (childrenByParent.get(block.id) ?? [])
    .map((child) => exportBlockMarkup(child, screen, childrenByParent, block))
    .join("");
  const attributes = `class="block block--${escapeHtml(
    block.tool,
  )} block--${escapeHtml(block.kind)}" ${metadata} style="${style}"`;
  if (block.tool === "block" && block.kind !== "compound") {
    return exportSemanticBlock(block, attributes, children);
  }
  return `<section ${attributes} aria-label="${escapeHtml(
    blockLabel(block),
  )}">${visual}${children}</section>`;
}

export function buildScreenHtml(screen: StudioScreen): string {
  const exportScreen = {
    ...screen,
    blocks: normalizeSemanticHierarchy(screen.blocks),
  };
  const childrenByParent = new Map<string | undefined, StudioBlock[]>();
  exportScreen.blocks.forEach((block) => {
    const parentExists = block.parentId
      ? exportScreen.blocks.some((candidate) => candidate.id === block.parentId)
      : false;
    const key = parentExists ? block.parentId : undefined;
    childrenByParent.set(key, [...(childrenByParent.get(key) ?? []), block]);
  });
  const markup = (childrenByParent.get(undefined) ?? [])
    .map((block) => exportBlockMarkup(block, exportScreen, childrenByParent))
    .join("\n");
  const intent = screen.intent?.trim() ?? "";
  const description =
    intent || `Structural wireframe for ${screen.name}, exported from Inlay.`;
  const css = `*{box-sizing:border-box}body{margin:0;padding:32px;background:#f4f0e7;color:#20201d;font-family:Arial,sans-serif;overflow:auto}.wireframe{position:relative;width:${screen.grid.width}px;height:${screen.grid.height}px;margin:auto;overflow:hidden;background:#fbf9f4;box-shadow:0 12px 40px #2f271c1a}.block{position:absolute;display:flex;align-items:center;justify-content:center;margin:0;border:var(--stroke-width) solid var(--stroke);border-radius:var(--radius);background:color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent);color:#20201d;font:600 12px/1.35 Arial,sans-serif}.block--text,.block--arrow{border-color:transparent;background:transparent;color:var(--ink)}.block-label,.element-content{position:relative;z-index:2;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:inherit}.block--text .block-label{padding:2px 4px;border-radius:2px;background:#fbf9f4e6;overflow-wrap:anywhere}.block--button{appearance:none;cursor:pointer}.block--input,.block--textarea,.block--select{padding:8px;font:500 12px/1.35 Arial,sans-serif}.block--textarea{resize:none}.block--slider,.block--progress{padding:8px}.block--image{object-fit:contain;background:linear-gradient(33deg,transparent 49.5%,color-mix(in srgb,var(--stroke) 35%,transparent) 50%,transparent 50.5%),linear-gradient(-33deg,transparent 49.5%,color-mix(in srgb,var(--stroke) 35%,transparent) 50%,transparent 50.5%),color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent)}.block--video{background:#20201d}.block--heading,.block--paragraph{justify-content:flex-start;padding:8px;text-align:left}.block--heading{font-size:20px}.block--paragraph{font-weight:400}.block--divider{display:block;border:0;border-top:var(--stroke-width) solid var(--stroke);border-radius:0;background:transparent}.block svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 0 1.5px #fbf9f4) drop-shadow(0 0 1.5px #fbf9f4)}.block svg line,.block svg polyline,.block svg polygon{fill:none;stroke:var(--ink);stroke-width:2;vector-effect:non-scaling-stroke}.block--arrow svg polyline{stroke-width:var(--stroke-width)}.block svg marker path{fill:var(--ink);stroke:none}.union-cells{position:absolute;inset:0}.union-cells i{position:absolute;border-style:solid;border-color:var(--stroke);background:color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent)}.block--compound,.block--pen[data-grid-cells]{border:0;background:transparent}@media(max-width:640px){body{padding:12px}}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(screen.name)} · Inlay wireframe</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="generator" content="Inlay">
  <meta name="inlay:handoff" content="Structure, hierarchy, and geometry are authoritative; visual styling is illustrative.">
  <style>${css}</style>
</head>
<body>
  <main class="wireframe" aria-label="${escapeHtml(screen.name)} wireframe" data-screen-intent="${escapeHtml(intent)}" data-grid-columns="${screen.grid.columns}" data-grid-rows="${screen.grid.rows}" data-grid-cell-size="${screen.grid.cellSize}" data-screen-width="${screen.grid.width}" data-screen-height="${screen.grid.height}">
${markup}
  </main>
</body>
</html>`;
}

function defaultLabel() {
  return "";
}

function createBlock(
  tool: Exclude<Tool, "select">,
  rect: { x: number; y: number; w: number; h: number },
  blocks: StudioBlock[],
  points?: GridCell[],
  forceSibling = false,
): StudioBlock {
  const provisional: StudioBlock = {
    id: makeId("block"),
    ...rect,
    tool,
    kind: tool === "block" ? "plain" : "plain",
    label: defaultLabel(),
    color: tool === "text" || tool === "arrow" ? "#2e2c28" : "#d9c6a5",
    opacity: tool === "block" || tool === "pen" ? 28 : 100,
    borderColor: "#2e2c28",
    borderWidth: tool === "text" ? 0 : 1,
    radius: 2,
    points,
    textAnchor: tool === "text" ? "center" : undefined,
    textAlign: tool === "text" ? "center" : undefined,
    textWeight: tool === "text" ? "regular" : undefined,
    textWrap: tool === "text" ? true : undefined,
    arrowStartAnchor: tool === "arrow" ? "center" : undefined,
    arrowEndAnchor: tool === "arrow" ? "center" : undefined,
  };
  const parent = forceSibling || tool === "arrow"
    ? undefined
    : blocks
        .filter(
          (candidate) =>
            blockCanContainChildren(candidate) &&
            rectContains(candidate, provisional),
        )
        .sort((a, b) => blockArea(a) - blockArea(b))[0];
  if (parent) provisional.parentId = parent.id;
  return provisional;
}

function blockLabel(block: StudioBlock) {
  if (block.label) return block.label;
  if (block.tool === "arrow") return "Arrow";
  if (block.tool === "pen") return "Custom block";
  const names: Partial<Record<BlockKind, string>> = {
    plain: "Block",
    container: "Section",
    card: "Article",
    header: "Header",
    navigation: "Navigation",
    main: "Main",
    aside: "Aside",
    footer: "Footer",
    heading: "Heading",
    paragraph: "Paragraph",
    image: "Image",
    video: "Video",
    button: "Button",
    input: "Input",
    textarea: "Textarea",
    select: "Select",
    slider: "Range",
    progress: "Progress",
    divider: "Divider",
    compound: "Union",
  };
  return names[block.kind] ?? "Block";
}

function SemanticBlockPreview({ block }: { block: StudioBlock }) {
  const label = block.label || blockLabel(block);
  const className = `wf-semantic-element wf-semantic-element--${block.kind}`;
  switch (block.kind) {
    case "plain":
      return (
        <div className={className} aria-hidden="true">
          {block.label ? (
            <span className="wf-semantic-element__content">{block.label}</span>
          ) : null}
        </div>
      );
    case "button":
      return (
        <button
          className={className}
          type="button"
          aria-hidden="true"
          inert
          tabIndex={-1}
        >
          {label}
        </button>
      );
    case "input":
      return (
        <input
          className={className}
          type="text"
          placeholder={label}
          aria-hidden="true"
          inert
          tabIndex={-1}
        />
      );
    case "textarea":
      return (
        <textarea
          className={className}
          value={block.label}
          placeholder="Textarea"
          aria-hidden="true"
          inert
          tabIndex={-1}
          readOnly
        />
      );
    case "select":
      return (
        <select
          className={className}
          aria-hidden="true"
          inert
          tabIndex={-1}
        >
          <option>{label}</option>
        </select>
      );
    case "slider":
      return (
        <input
          className={className}
          type="range"
          min="0"
          max="100"
          value="50"
          aria-hidden="true"
          inert
          tabIndex={-1}
          readOnly
        />
      );
    case "progress":
      return (
        <progress
          className={className}
          max="100"
          value="50"
          aria-hidden="true"
        >
          50%
        </progress>
      );
    case "image":
      return (
        // The transparent source keeps this a real img element while CSS supplies
        // the low-fidelity placeholder treatment.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={className}
          src={TRANSPARENT_PIXEL}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      );
    case "video":
      return (
        <video
          className={className}
          aria-hidden="true"
          inert
          controls
          muted
          preload="none"
          tabIndex={-1}
        />
      );
    case "heading":
      return (
        <h2 className={className} aria-hidden="true">
          {block.label || "Heading"}
        </h2>
      );
    case "paragraph":
      return (
        <p className={className} aria-hidden="true">
          {block.label || "Paragraph text"}
        </p>
      );
    case "divider":
      return <hr className={className} aria-hidden="true" />;
    default:
      return (
        <div className={className} aria-hidden="true">
          {block.label ? (
            <span className="wf-semantic-element__content">{block.label}</span>
          ) : null}
        </div>
      );
  }
}

function textAnchorStyle(anchor: TextAnchor = "center"): CSSProperties {
  const vertical = anchor.startsWith("top")
    ? "flex-start"
    : anchor.startsWith("bottom")
      ? "flex-end"
      : "center";
  const horizontal = anchor.endsWith("left")
    ? "flex-start"
    : anchor.endsWith("right")
      ? "flex-end"
      : "center";
  return { alignItems: vertical, justifyContent: horizontal };
}

function arrowRouteBetweenCells(start: GridCell, end: GridCell): GridCell[] {
  if (start.x === end.x || start.y === end.y) {
    return [start, end];
  }
  return [start, { x: end.x, y: start.y }, end];
}

function arrowDisplayHalfRoute(route: GridCell[]) {
  return route.map((point) => ({
    x2: point.x * 2 + 1,
    y2: point.y * 2 + 1,
  }));
}

function roundedOrthogonalPath(
  points: Array<{ x: number; y: number }>,
  radius = 0.34,
) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1];
    const corner = points[index];
    const next = points[index + 1];
    const incomingLength = Math.hypot(
      corner.x - previous.x,
      corner.y - previous.y,
    );
    const outgoingLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    const cornerRadius = Math.min(radius, incomingLength / 2, outgoingLength / 2);
    if (!cornerRadius) {
      path += ` L ${corner.x} ${corner.y}`;
      continue;
    }
    const entry = {
      x: corner.x - ((corner.x - previous.x) / incomingLength) * cornerRadius,
      y: corner.y - ((corner.y - previous.y) / incomingLength) * cornerRadius,
    };
    const exit = {
      x: corner.x + ((next.x - corner.x) / outgoingLength) * cornerRadius,
      y: corner.y + ((next.y - corner.y) / outgoingLength) * cornerRadius,
    };
    path += ` L ${entry.x} ${entry.y} Q ${corner.x} ${corner.y} ${exit.x} ${exit.y}`;
  }
  const last = points[points.length - 1];
  return `${path} L ${last.x} ${last.y}`;
}

function penPointPosition(block: StudioBlock, point: GridCell) {
  const vertexSpace = block.pointSpace === "vertices";
  return {
    x: ((point.x + (vertexSpace ? 0 : 0.5)) / block.w) * 100,
    y: ((point.y + (vertexSpace ? 0 : 0.5)) / block.h) * 100,
  };
}

function contrastSafeInk(color: string) {
  const luminance = (value: string) => {
    const channels = [1, 3, 5].map(
      (index) => Number.parseInt(value.slice(index, index + 2), 16) / 255,
    );
    const [red, green, blue] = channels.map((channel) =>
      channel <= 0.03928
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const safe = safeCssColor(color, "#20201d");
  const foreground = luminance(safe);
  const background = luminance("#fbf9f4");
  const contrast =
    (Math.max(foreground, background) + 0.05) /
    (Math.min(foreground, background) + 0.05);
  return contrast >= 4.5 ? safe : "#20201d";
}

function treePaintOrder(blocks: StudioBlock[]) {
  const order = new Map<string, number>();
  const children = new Map<string | undefined, StudioBlock[]>();
  blocks.forEach((block) => {
    const parentExists =
      block.parentId && blocks.some((candidate) => candidate.id === block.parentId);
    const parentId = parentExists ? block.parentId : undefined;
    children.set(parentId, [...(children.get(parentId) ?? []), block]);
  });
  const visit = (block: StudioBlock) => {
    order.set(block.id, order.size + 1);
    (children.get(block.id) ?? []).forEach(visit);
  };
  (children.get(undefined) ?? []).forEach(visit);
  return order;
}

export function validateNumericDraft(rawValue: string, minimum: number, maximum: number) {
  const trimmed = rawValue.trim();
  const range = `${minimum}–${maximum}`;
  if (!trimmed) {
    return { valid: false as const, message: `Whole number, ${range}.` };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { valid: false as const, message: `Whole number, ${range}.` };
  }
  const value = Number(trimmed);
  if (value < minimum || value > maximum) {
    return { valid: false as const, message: `Use ${range}.` };
  }
  return { valid: true as const, value };
}

type NumericDraftFieldProps = {
  id: string;
  label: string;
  accessibleLabel: string;
  value: number;
  minimum: number;
  maximum: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
};

function NumericDraftField({
  id,
  label,
  accessibleLabel,
  value,
  minimum,
  maximum,
  disabled = false,
  onCommit,
}: NumericDraftFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  const editingRef = useRef(false);
  const suppressBlurRef = useRef(false);
  const helpId = `${id}-help`;

  useEffect(() => {
    if (editingRef.current) return;
    setDraft(String(value));
    setError(null);
  }, [value]);

  const commitDraft = () => {
    const result = validateNumericDraft(draft, minimum, maximum);
    if (!result.valid) {
      setError(result.message);
      return;
    }
    setDraft(String(result.value));
    setError(null);
    if (result.value !== value) onCommit(result.value);
  };

  return (
    <label className="wf-number-field">
      <span>{label}</span>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        aria-label={accessibleLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={helpId}
        onFocus={() => {
          editingRef.current = true;
        }}
        onChange={(event) => {
          const nextDraft = event.target.value;
          setDraft(nextDraft);
          if (!nextDraft.trim() || /^[+-]?$/.test(nextDraft.trim())) {
            setError(null);
            return;
          }
          const result = validateNumericDraft(nextDraft, minimum, maximum);
          setError(result.valid ? null : result.message);
        }}
        onBlur={() => {
          editingRef.current = false;
          if (suppressBlurRef.current) {
            suppressBlurRef.current = false;
            return;
          }
          commitDraft();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commitDraft();
          } else if (event.key === "Escape") {
            event.preventDefault();
            suppressBlurRef.current = true;
            setDraft(String(value));
            setError(null);
            event.currentTarget.blur();
          }
        }}
      />
      <small
        id={helpId}
        className={error ? "wf-number-field__help wf-number-field__help--error" : "wf-number-field__help"}
      >
        {error ?? `${minimum}–${maximum}`}
      </small>
    </label>
  );
}

export function WireframeStudio() {
  const [project, setProject] = useState<ProjectState>(makeInitialProject);
  const [hydrated, setHydrated] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [interaction, setInteraction] = useState<Interaction | null>(null);
  const [penDraft, setPenDraft] = useState<PenDraft | null>(null);
  const [previewRect, setPreviewRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [keyboardCursor, setKeyboardCursor] = useState<GridCell>({ x: 0, y: 0 });
  const [canvasFocused, setCanvasFocused] = useState(false);
  const [zoom, setZoom] = useState(0.78);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [compact, setCompact] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [inspectorChoice, setInspectorChoice] = useState<{
    mode: "canvas" | "selection";
    selectionKey: string;
  } | null>(null);
  const [pendingTextEditId, setPendingTextEditId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    selectedIds: string[];
    descendantIds: string[];
  } | null>(null);
  const [renamingScreenId, setRenamingScreenId] = useState<string | null>(null);
  const [renamingScreenName, setRenamingScreenName] = useState("");
  const [openScreenMenuId, setOpenScreenMenuId] = useState<string | null>(null);
  const [screenMenuPosition, setScreenMenuPosition] = useState({ top: 0, left: 0 });
  const [manualCopyNote, setManualCopyNote] = useState<string | null>(null);
  const [notice, setNotice] = useState("Ready");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const [historyAvailability, setHistoryAvailability] = useState({
    canUndo: false,
    canRedo: false,
  });
  const canvasRef = useRef<HTMLDivElement>(null);
  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const leftToggleRef = useRef<HTMLButtonElement>(null);
  const rightToggleRef = useRef<HTMLButtonElement>(null);
  const leftCloseRef = useRef<HTMLButtonElement>(null);
  const rightCloseRef = useRef<HTMLButtonElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);
  const manualCopyRef = useRef<HTMLTextAreaElement>(null);
  const screenMenuRef = useRef<HTMLDivElement>(null);
  const screenMenuTriggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const screenSelectRefs = useRef(new Map<string, HTMLButtonElement>());
  const suppressLabelBlurRef = useRef(false);
  const deleteChoiceRef = useRef<HTMLButtonElement>(null);
  const historyRef = useRef<ProjectState[]>([]);
  const futureRef = useRef<ProjectState[]>([]);
  const futureBeforeInteractionRef = useRef<ProjectState[]>([]);
  const inspectorEditStartRef = useRef<ProjectState | null>(null);
  const projectRef = useRef(project);
  const interactionRef = useRef<Interaction | null>(null);
  const penDraftRef = useRef<PenDraft | null>(null);
  const zoomRef = useRef(zoom);

  const syncHistoryAvailability = useCallback(() => {
    setHistoryAvailability({
      canUndo: historyRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }, []);

  const activeScreen =
    project.screens.find((screen) => screen.id === project.activeScreenId) ??
    project.screens[0];
  const gridMetrics = useMemo(
    () =>
      squareGridMetrics(
        activeScreen?.grid.width ?? DEFAULT_GRID.width,
        activeScreen?.grid.height ?? DEFAULT_GRID.height,
        activeScreen?.grid.columns ?? DEFAULT_GRID.columns,
        activeScreen?.grid.rows ?? DEFAULT_GRID.rows,
        activeScreen?.grid.cellSize ?? DEFAULT_GRID.cellSize,
      ),
    [activeScreen],
  );
  const effectiveGridGap = Math.min(
    activeScreen?.grid.gap ?? 0,
    Math.max(0, gridMetrics.cellSize - 1),
  );
  const selectedBlocks = useMemo(
    () =>
      activeScreen?.blocks.filter((block) => selectedIds.includes(block.id)) ?? [],
    [activeScreen, selectedIds],
  );
  const primaryBlock = selectedBlocks[selectedBlocks.length - 1];
  const unionReadiness = useMemo(
    () =>
      activeScreen
        ? evaluateUnionReadiness(activeScreen, selectedBlocks)
        : { allowed: false, reason: "No active screen" },
    [activeScreen, selectedBlocks],
  );
  const selectionKey = selectedIds.join("|");
  const inspectorMode =
    selectedIds.length === 0
      ? "canvas"
      : inspectorChoice?.selectionKey === selectionKey
        ? inspectorChoice.mode
        : "selection";
  const paintOrder = useMemo(
    () => treePaintOrder(activeScreen?.blocks ?? []),
    [activeScreen],
  );
  const primaryGeometryRanges = useMemo(() => {
    if (!primaryBlock || !activeScreen) return null;
    const descendants = getDescendantIds(activeScreen, primaryBlock.id);
    const movingIds = new Set([primaryBlock.id, ...descendants]);
    const moving = activeScreen.blocks.filter((block) => movingIds.has(block.id));
    const parent = primaryBlock.parentId
      ? activeScreen.blocks.find((block) => block.id === primaryBlock.parentId)
      : undefined;
    const xMinimumDelta = Math.max(
      -Math.min(...moving.map((block) => block.x)),
      parent ? parent.x - primaryBlock.x : Number.NEGATIVE_INFINITY,
    );
    const xMaximumDelta = Math.min(
      ...moving.map((block) => activeScreen.grid.columns - block.x - block.w),
      parent
        ? parent.x + parent.w - primaryBlock.x - primaryBlock.w
        : Number.POSITIVE_INFINITY,
    );
    const yMinimumDelta = Math.max(
      -Math.min(...moving.map((block) => block.y)),
      parent ? parent.y - primaryBlock.y : Number.NEGATIVE_INFINITY,
    );
    const yMaximumDelta = Math.min(
      ...moving.map((block) => activeScreen.grid.rows - block.y - block.h),
      parent
        ? parent.y + parent.h - primaryBlock.y - primaryBlock.h
        : Number.POSITIVE_INFINITY,
    );
    const childBlocks = activeScreen.blocks.filter((block) => descendants.has(block.id));
    const minimumWidth = childBlocks.length
      ? Math.max(...childBlocks.map((block) => block.x + block.w - primaryBlock.x))
      : 1;
    const minimumHeight = childBlocks.length
      ? Math.max(...childBlocks.map((block) => block.y + block.h - primaryBlock.y))
      : 1;
    return {
      x: {
        minimum: primaryBlock.x + xMinimumDelta + 1,
        maximum: primaryBlock.x + xMaximumDelta + 1,
      },
      y: {
        minimum: primaryBlock.y + yMinimumDelta + 1,
        maximum: primaryBlock.y + yMaximumDelta + 1,
      },
      w: {
        minimum: minimumWidth,
        maximum: parent
          ? parent.x + parent.w - primaryBlock.x
          : activeScreen.grid.columns - primaryBlock.x,
      },
      h: {
        minimum: minimumHeight,
        maximum: parent
          ? parent.y + parent.h - primaryBlock.y
          : activeScreen.grid.rows - primaryBlock.y,
      },
    };
  }, [activeScreen, primaryBlock]);

  useEffect(() => {
    if (!pendingTextEditId || primaryBlock?.id !== pendingTextEditId || !rightOpen) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      labelInputRef.current?.focus();
      labelInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingTextEditId, primaryBlock?.id, rightOpen]);

  useEffect(() => {
    if (!pendingDelete) return;
    const frame = window.requestAnimationFrame(() => deleteChoiceRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [pendingDelete]);

  useEffect(() => {
    if (!manualCopyNote) return;
    const frame = window.requestAnimationFrame(() => {
      manualCopyRef.current?.focus();
      manualCopyRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [manualCopyNote]);

  const closeScreenMenu = useCallback((restoreFocus = true) => {
    const closingId = openScreenMenuId;
    setOpenScreenMenuId(null);
    if (restoreFocus && closingId) {
      window.requestAnimationFrame(() => {
        screenMenuTriggerRefs.current.get(closingId)?.focus();
      });
    }
  }, [openScreenMenuId]);

  const toggleScreenMenu = useCallback(
    (screenId: string, trigger: HTMLButtonElement) => {
      if (openScreenMenuId === screenId) {
        closeScreenMenu();
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const menuWidth = 156;
      const menuHeight = 126;
      setScreenMenuPosition({
        left: clamp(rect.right - menuWidth, 8, window.innerWidth - menuWidth - 8),
        top:
          rect.bottom + menuHeight <= window.innerHeight - 8
            ? rect.bottom + 4
            : Math.max(8, rect.top - menuHeight - 4),
      });
      setOpenScreenMenuId(screenId);
    },
    [closeScreenMenu, openScreenMenuId],
  );

  useEffect(() => {
    if (!openScreenMenuId) return;
    const frame = window.requestAnimationFrame(() => {
      screenMenuRef.current
        ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [openScreenMenuId]);

  useEffect(() => {
    if (!openScreenMenuId) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const trigger = screenMenuTriggerRefs.current.get(openScreenMenuId);
      if (
        target &&
        !screenMenuRef.current?.contains(target) &&
        !trigger?.contains(target)
      ) {
        closeScreenMenu(false);
      }
    };
    const closeForViewportChange = () => closeScreenMenu(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", closeForViewportChange);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", closeForViewportChange);
    };
  }, [closeScreenMenu, openScreenMenuId]);

  const onScreenMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
    if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[nextIndex]?.focus();
  };

  const openDrawer = useCallback((side: "left" | "right") => {
    if (side === "left") {
      setLeftOpen(true);
      if (compact) setRightOpen(false);
    } else {
      setRightOpen(true);
      if (compact) setLeftOpen(false);
    }
    if (compact) {
      window.requestAnimationFrame(() => {
        (side === "left" ? leftCloseRef : rightCloseRef).current?.focus();
      });
    }
  }, [compact]);

  const closeDrawer = useCallback((side: "left" | "right", restoreFocus = true) => {
    if (side === "left") setLeftOpen(false);
    else setRightOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        (side === "left" ? leftToggleRef : rightToggleRef).current?.focus();
      });
    }
  }, []);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    interactionRef.current = interaction;
  }, [interaction]);

  useEffect(() => {
    penDraftRef.current = penDraft;
  }, [penDraft]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const collapseDrawersForCompactViewport = () => {
      const isCompact = window.innerWidth <= COMPACT_VIEWPORT_MAX;
      setCompact(isCompact);
      if (isCompact) {
        setLeftOpen(false);
        setRightOpen(false);
        const current = projectRef.current.screens.find(
          (screen) => screen.id === projectRef.current.activeScreenId,
        );
        if (current) {
          const compactFit = clamp(
            Math.max(240, window.innerWidth - 76) / current.grid.width,
            0.25,
            0.78,
          );
          setZoom((value) => Math.min(value, compactFit));
        }
      }
    };
    collapseDrawersForCompactViewport();
    window.addEventListener("resize", collapseDrawersForCompactViewport);
    return () =>
      window.removeEventListener("resize", collapseDrawersForCompactViewport);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved =
          window.localStorage.getItem(STORAGE_KEY) ??
          window.localStorage.getItem(LEGACY_STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (isStoredProject(parsed)) {
            setProject(normalizeProjectGrids(parsed));
          } else {
            setNotice("Stored project was invalid; a fresh project was opened");
          }
        }
      } catch {
        setNotice("A fresh project was opened");
      } finally {
        setHydrated(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!hydrated || interaction) return;
    const saveTimer = window.setTimeout(() => {
      try {
        if (!isStoredProject(project)) {
          setSaveStatus("unavailable");
          setNotice("This change could not be saved — undo and try again");
          return;
        }
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
        setSaveStatus("saved");
      } catch {
        setSaveStatus("unavailable");
        setNotice("Local save unavailable — export remains available");
      }
    }, 220);
    return () => window.clearTimeout(saveTimer);
  }, [hydrated, interaction, project]);

  const commit = useCallback(
    (recipe: (current: ProjectState) => ProjectState, message?: string) => {
      setSaveStatus("saving");
      setProject((current) => {
        historyRef.current.push(cloneProject(current));
        if (historyRef.current.length > 80) historyRef.current.shift();
        futureRef.current = [];
        const next = recipe(current);
        projectRef.current = next;
        return next;
      });
      setHistoryAvailability({ canUndo: true, canRedo: false });
      if (message) setNotice(message);
    },
    [],
  );

  const updateActiveScreen = useCallback(
    (
      updater: (screen: StudioScreen) => StudioScreen,
      message?: string,
      addHistory = true,
    ) => {
      const apply = (current: ProjectState): ProjectState => ({
        ...current,
        screens: current.screens.map((screen) =>
          screen.id === current.activeScreenId ? updater(screen) : screen,
        ),
      });
      if (addHistory) commit(apply, message);
      else {
        setProject((current) => {
          const next = apply(current);
          projectRef.current = next;
          return next;
        });
        if (message) setNotice(message);
      }
    },
    [commit],
  );

  const undo = useCallback(() => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    futureRef.current.push(cloneProject(projectRef.current));
    projectRef.current = previous;
    penDraftRef.current = null;
    setProject(previous);
    setPenDraft(null);
    setKeyboardCursor({ x: 0, y: 0 });
    setPendingTextEditId(null);
    setPendingDelete(null);
    setSelectedIds([]);
    setNotice("Undid last change");
    syncHistoryAvailability();
  }, [syncHistoryAvailability]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(cloneProject(projectRef.current));
    projectRef.current = next;
    penDraftRef.current = null;
    setProject(next);
    setPenDraft(null);
    setKeyboardCursor({ x: 0, y: 0 });
    setPendingTextEditId(null);
    setPendingDelete(null);
    setSelectedIds([]);
    setNotice("Redid last change");
    syncHistoryAvailability();
  }, [syncHistoryAvailability]);

  const cancelActiveInteraction = useCallback((message = "Gesture cancelled") => {
    const active = interactionRef.current;
    if (!active) return false;
    if (active.mode === "marquee") {
      setSelectedIds(active.originalSelectedIds);
      interactionRef.current = null;
      setInteraction(null);
      setPreviewRect(null);
      setNotice(message);
      return true;
    }
    const original = historyRef.current.pop();
    if (original) {
      projectRef.current = original;
      setProject(original);
    }
    futureRef.current = futureBeforeInteractionRef.current;
    futureBeforeInteractionRef.current = [];
    interactionRef.current = null;
    setInteraction(null);
    setPreviewRect(null);
    setNotice(message);
    syncHistoryAvailability();
    return true;
  }, [syncHistoryAvailability]);

  const pointToCell = useCallback(
    (clientX: number, clientY: number): GridCell | null => {
      const canvas = canvasRef.current;
      if (!canvas || !activeScreen || !gridMetrics) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const artboardX =
        ((clientX - rect.left) / rect.width) * activeScreen.grid.width;
      const artboardY =
        ((clientY - rect.top) / rect.height) * activeScreen.grid.height;
      const gridX = artboardX - gridMetrics.offsetX;
      const gridY = artboardY - gridMetrics.offsetY;
      if (
        gridX < 0 ||
        gridY < 0 ||
        gridX >= gridMetrics.gridWidth ||
        gridY >= gridMetrics.gridHeight
      ) {
        return null;
      }
      return {
        x: Math.floor(gridX / gridMetrics.cellSize),
        y: Math.floor(gridY / gridMetrics.cellSize),
      };
    },
    [activeScreen, gridMetrics],
  );

  const pointToVertex = useCallback(
    (clientX: number, clientY: number): GridCell | null => {
      const canvas = canvasRef.current;
      if (!canvas || !activeScreen || !gridMetrics) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const artboardX =
        ((clientX - rect.left) / rect.width) * activeScreen.grid.width;
      const artboardY =
        ((clientY - rect.top) / rect.height) * activeScreen.grid.height;
      const gridX = artboardX - gridMetrics.offsetX;
      const gridY = artboardY - gridMetrics.offsetY;
      const tolerance = gridMetrics.cellSize / 2;
      if (
        gridX < -tolerance ||
        gridY < -tolerance ||
        gridX > gridMetrics.gridWidth + tolerance ||
        gridY > gridMetrics.gridHeight + tolerance
      ) {
        return null;
      }
      return {
        x: clamp(
          Math.round(gridX / gridMetrics.cellSize),
          0,
          activeScreen.grid.columns,
        ),
        y: clamp(
          Math.round(gridY / gridMetrics.cellSize),
          0,
          activeScreen.grid.rows,
        ),
      };
    },
    [activeScreen, gridMetrics],
  );

  const pointToGridPosition = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas || !activeScreen) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const artboardX =
        ((clientX - rect.left) / rect.width) * activeScreen.grid.width;
      const artboardY =
        ((clientY - rect.top) / rect.height) * activeScreen.grid.height;
      return {
        x: clamp(
          (artboardX - gridMetrics.offsetX) / gridMetrics.cellSize,
          0,
          activeScreen.grid.columns,
        ),
        y: clamp(
          (artboardY - gridMetrics.offsetY) / gridMetrics.cellSize,
          0,
          activeScreen.grid.rows,
        ),
      };
    },
    [activeScreen, gridMetrics],
  );

  useEffect(() => {
    const scrollArea = canvasScrollRef.current;
    if (!scrollArea) return;
    const handleTrackpadZoom = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      cancelActiveInteraction("Gesture cancelled before zooming");
      const canvas = canvasRef.current;
      if (!canvas) return;
      const oldZoom = zoomRef.current;
      const oldRect = canvas.getBoundingClientRect();
      const localX = (event.clientX - oldRect.left) / oldZoom;
      const localY = (event.clientY - oldRect.top) / oldZoom;
      const focalClientX = event.clientX;
      const focalClientY = event.clientY;
      const nextZoom = clamp(oldZoom * Math.exp(-event.deltaY * 0.0025), 0.25, 1.5);
      if (Math.abs(nextZoom - oldZoom) < 0.001) return;
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
      window.requestAnimationFrame(() => {
        const nextRect = canvas.getBoundingClientRect();
        scrollArea.scrollLeft += nextRect.left + localX * nextZoom - focalClientX;
        scrollArea.scrollTop += nextRect.top + localY * nextZoom - focalClientY;
      });
    };
    scrollArea.addEventListener("wheel", handleTrackpadZoom, { passive: false });
    return () => scrollArea.removeEventListener("wheel", handleTrackpadZoom);
  }, [cancelActiveInteraction]);

  const allDescendants = useCallback(
    (rootIds: string[]) => {
      if (!activeScreen) return rootIds;
      const result = new Set(rootIds);
      let changed = true;
      while (changed) {
        changed = false;
        activeScreen.blocks.forEach((block) => {
          if (block.parentId && result.has(block.parentId) && !result.has(block.id)) {
            result.add(block.id);
            changed = true;
          }
        });
      }
      return [...result];
    },
    [activeScreen],
  );

  const closePenDraft = useCallback(
    (forceSibling = false) => {
      const draft = penDraftRef.current;
      const screen = projectRef.current.screens.find(
        (item) => item.id === projectRef.current.activeScreenId,
      );
      if (!draft || !screen) return;
      const closedVertices = extendOrthogonalPath(
        draft.vertices,
        draft.vertices[0],
      );
      const validation = validatePolygon(closedVertices);
      if (!validation.valid) {
        setNotice(
          validation.reason === "self-intersection"
            ? "That closing edge crosses the shape"
            : "Place at least three corners with visible area",
        );
        return;
      }
      const orthogonalVertices = validation.vertices;
      let occupied: ReturnType<typeof normalizeCells>;
      try {
        occupied = normalizeCells(
          rasterizeOrthogonalPolygon(orthogonalVertices),
        );
      } catch {
        setNotice("Draw a closed shape made from horizontal and vertical edges");
        return;
      }
      const rect = {
        x: occupied.frame.x,
        y: occupied.frame.y,
        w: occupied.frame.width,
        h: occupied.frame.height,
      };
      const points = orthogonalVertices.map((point) => ({
        x: point.x - occupied.frame.x,
        y: point.y - occupied.frame.y,
      }));
      const block = {
        ...createBlock(
          "pen",
          rect,
          screen.blocks,
          points,
          forceSibling,
        ),
        pointSpace: "vertices" as const,
        unionCells: occupied.relativeCells,
      };
      updateActiveScreen(
        (current) => ({ ...current, blocks: [...current.blocks, block] }),
        "Pen shape closed",
      );
      setPenDraft(null);
      penDraftRef.current = null;
      setSelectedIds([block.id]);
    },
    [updateActiveScreen],
  );

  const addPenVertex = useCallback(
    (vertex: GridCell, forceSibling = false) => {
      const draft = penDraftRef.current;
      if (!draft) {
        const next = { vertices: [vertex], hover: vertex };
        penDraftRef.current = next;
        setPenDraft(next);
        setNotice("Pen started — click corners, then click the first point to close");
        return;
      }
      const origin = draft.vertices[0];
      if (vertex.x === origin.x && vertex.y === origin.y) {
        if (draft.vertices.length < 3) {
          setNotice("Place at least three corners before closing");
          return;
        }
        closePenDraft(forceSibling);
        return;
      }
      const last = draft.vertices[draft.vertices.length - 1];
      if (last.x === vertex.x && last.y === vertex.y) {
        setNotice("Choose a different grid point");
        return;
      }
      const next = {
        ...draft,
        vertices: extendOrthogonalPath(draft.vertices, vertex),
        hover: vertex,
      };
      penDraftRef.current = next;
      setPenDraft(next);
      setNotice(`${next.vertices.length} corners — click the first point to close`);
    },
    [closePenDraft],
  );

  const chooseTool = useCallback((nextTool: Tool) => {
    if (nextTool !== "pen" && penDraftRef.current) {
      penDraftRef.current = null;
      setPenDraft(null);
      setNotice("Pen draft cancelled");
    }
    setTool(nextTool);
    if (nextTool !== "pen" || !penDraftRef.current) {
      setNotice(TOOL_INSTRUCTIONS[nextTool]);
    }
  }, []);

  const resetCanvasTransientState = useCallback(() => {
    penDraftRef.current = null;
    setPenDraft(null);
    setInteraction(null);
    interactionRef.current = null;
    setPreviewRect(null);
    setKeyboardCursor({ x: 0, y: 0 });
    setPendingTextEditId(null);
    setPendingDelete(null);
    setManualCopyNote(null);
  }, []);

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !activeScreen) return;
    if (tool === "pen") {
      const vertex = pointToVertex(event.clientX, event.clientY);
      if (!vertex) return;
      event.preventDefault();
      addPenVertex(vertex, event.altKey);
      return;
    }
    const cell = pointToCell(event.clientX, event.clientY);
    if (!cell) return;
    if (tool === "select") {
      event.preventDefault();
      const nextInteraction: MarqueeInteraction = {
        mode: "marquee",
        start: cell,
        current: cell,
        additive: event.shiftKey,
        originalSelectedIds: [...selectedIds],
      };
      interactionRef.current = nextInteraction;
      setInteraction(nextInteraction);
      setPreviewRect(normalizeRect(cell, cell));
      if (!event.shiftKey) setSelectedIds([]);
      return;
    }
    event.preventDefault();
    const nextInteraction: DrawInteraction = {
      mode: "draw",
      start: cell,
      current: cell,
      tool,
      points: [cell],
    };
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
    setPreviewRect(tool === "arrow" ? null : normalizeRect(cell, cell));
    historyRef.current.push(cloneProject(projectRef.current));
    futureBeforeInteractionRef.current = futureRef.current.map(cloneProject);
    futureRef.current = [];
  };

  const onBlockPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    block: StudioBlock,
  ) => {
    if (event.button !== 0 || !activeScreen) return;
    if (tool !== "select") return;
    event.stopPropagation();
    const cell = pointToCell(event.clientX, event.clientY);
    if (!cell) return;
    const altStack = event.altKey
      ? activeScreen.blocks
        .filter(
          (candidate) =>
            cell.x >= candidate.x &&
            cell.x < candidate.x + candidate.w &&
            cell.y >= candidate.y &&
            cell.y < candidate.y + candidate.h,
        )
        .reverse()
      : undefined;
    if (event.altKey) event.preventDefault();
    let nextSelection: string[];
    if (altStack) {
      const selectedInStack = [...selectedIds]
        .reverse()
        .find((id) => altStack.some((candidate) => candidate.id === id));
      nextSelection = [selectedInStack ?? block.id];
    } else if (event.shiftKey) {
      nextSelection = selectedIds.includes(block.id)
        ? selectedIds.filter((id) => id !== block.id)
        : [...selectedIds, block.id];
    } else {
      nextSelection = selectedIds.includes(block.id) ? selectedIds : [block.id];
    }
    setSelectedIds(nextSelection);
    if (event.shiftKey) return;
    const selectedForMove = nextSelection.length ? nextSelection : [block.id];
    const selectedSet = new Set(selectedForMove);
    const rootIds = selectedForMove.filter((id) => {
      let parentId = activeScreen.blocks.find((candidate) => candidate.id === id)?.parentId;
      while (parentId) {
        if (selectedSet.has(parentId)) return false;
        parentId = activeScreen.blocks.find((candidate) => candidate.id === parentId)?.parentId;
      }
      return true;
    });
    const movingIds = allDescendants(rootIds);
    const original: MoveInteraction["original"] = {};
    activeScreen.blocks.forEach((candidate) => {
      if (movingIds.includes(candidate.id)) {
        original[candidate.id] = {
          x: candidate.x,
          y: candidate.y,
          w: candidate.w,
          h: candidate.h,
        };
      }
    });
    historyRef.current.push(cloneProject(projectRef.current));
    futureBeforeInteractionRef.current = futureRef.current.map(cloneProject);
    futureRef.current = [];
    const nextInteraction: MoveInteraction = {
      mode: "move",
      start: cell,
      original,
      blockIds: movingIds,
      rootIds,
      altCycleIds: altStack?.map((candidate) => candidate.id),
    };
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
  };

  const onResizePointerDown = (
    event: ReactPointerEvent<HTMLSpanElement>,
    block: StudioBlock,
    handle: Handle,
  ) => {
    if (!activeScreen || !isResizableBlock(block)) return;
    event.preventDefault();
    event.stopPropagation();
    const cell = resizeAnchorForBlock(block, handle);
    historyRef.current.push(cloneProject(projectRef.current));
    futureBeforeInteractionRef.current = futureRef.current.map(cloneProject);
    futureRef.current = [];
    const nextInteraction: ResizeInteraction = {
      mode: "resize",
      start: cell,
      original: { x: block.x, y: block.y, w: block.w, h: block.h },
      blockId: block.id,
      handle,
    };
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
  };

  const onUnionEdgePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    block: StudioBlock,
    relativeRun: UnionBoundaryRun,
  ) => {
    if (
      !activeScreen ||
      (block.kind !== "compound" && block.tool !== "pen") ||
      !block.unionCells?.length
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (getDescendantIds(activeScreen, block.id).size) {
      setNotice("Move nested blocks out before reshaping this block");
      return;
    }
    const position = pointToGridPosition(event.clientX, event.clientY);
    if (!position) return;
    const run: UnionBoundaryRun =
      relativeRun.axis === "horizontal"
        ? {
            ...relativeRun,
            id: `${relativeRun.side}:${relativeRun.line + block.y}:${relativeRun.start + block.x}:${relativeRun.end + block.x}`,
            line: relativeRun.line + block.y,
            start: relativeRun.start + block.x,
            end: relativeRun.end + block.x,
          }
        : {
            ...relativeRun,
            id: `${relativeRun.side}:${relativeRun.line + block.x}:${relativeRun.start + block.y}:${relativeRun.end + block.y}`,
            line: relativeRun.line + block.x,
            start: relativeRun.start + block.y,
            end: relativeRun.end + block.y,
          };
    const originalCells = block.unionCells.map((cell) => ({
      x: block.x + cell.x,
      y: block.y + cell.y,
    }));
    historyRef.current.push(cloneProject(projectRef.current));
    futureBeforeInteractionRef.current = futureRef.current.map(cloneProject);
    futureRef.current = [];
    const nextInteraction: UnionEdgeInteraction = {
      mode: "union-edge",
      blockId: block.id,
      run,
      originalCells,
      startNormal: relativeRun.axis === "horizontal" ? position.y : position.x,
    };
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
  };

  const beginArrowInteraction = (
    event: ReactPointerEvent<HTMLButtonElement>,
    block: StudioBlock,
    edit:
      | { mode: "arrow-endpoint"; endpoint: "start" | "end" }
      | { mode: "arrow-segment"; segmentIndex: number },
  ) => {
    if (!activeScreen || block.tool !== "arrow") return;
    const route = block.points?.length
      ? block.points
      : [
          { x: 0, y: 0 },
          { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
        ];
    const originalPoints = route.map((point) => ({
      x: block.x + point.x,
      y: block.y + point.y,
    }));
    event.preventDefault();
    event.stopPropagation();
    historyRef.current.push(cloneProject(projectRef.current));
    futureBeforeInteractionRef.current = futureRef.current.map(cloneProject);
    futureRef.current = [];
    let nextInteraction:
      | ArrowEndpointInteraction
      | ArrowSegmentInteraction
      | null = null;
    if (edit.mode === "arrow-endpoint") {
      nextInteraction = {
        mode: "arrow-endpoint",
        blockId: block.id,
        endpoint: edit.endpoint,
        originalPoints,
      };
    } else if (edit.mode === "arrow-segment") {
      const position = pointToGridPosition(event.clientX, event.clientY);
      const start = originalPoints[edit.segmentIndex];
      const end = originalPoints[edit.segmentIndex + 1];
      if (!position || !start || !end) {
        historyRef.current.pop();
        futureRef.current = futureBeforeInteractionRef.current;
        return;
      }
      nextInteraction = {
        mode: "arrow-segment",
        blockId: block.id,
        segmentIndex: edit.segmentIndex,
        originalPoints,
        startNormal: start.y === end.y ? position.y : position.x,
      };
    }
    if (!nextInteraction) return;
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
  };

  const resizeUnionFromKeyboard = (
    block: StudioBlock,
    relativeRun: UnionBoundaryRun,
    delta: number,
  ) => {
    if (!activeScreen || !block.unionCells?.length) return;
    if (getDescendantIds(activeScreen, block.id).size) {
      setNotice("Move nested blocks out before reshaping this block");
      return;
    }
    const run: UnionBoundaryRun =
      relativeRun.axis === "horizontal"
        ? {
            ...relativeRun,
            id: `${relativeRun.side}:${relativeRun.line + block.y}:${relativeRun.start + block.x}:${relativeRun.end + block.x}`,
            line: relativeRun.line + block.y,
            start: relativeRun.start + block.x,
            end: relativeRun.end + block.x,
          }
        : {
            ...relativeRun,
            id: `${relativeRun.side}:${relativeRun.line + block.x}:${relativeRun.start + block.y}:${relativeRun.end + block.y}`,
            line: relativeRun.line + block.x,
            start: relativeRun.start + block.y,
            end: relativeRun.end + block.y,
          };
    const result = resizeUnionBoundary(
      block.unionCells.map((cell) => ({
        x: block.x + cell.x,
        y: block.y + cell.y,
      })),
      run,
      delta,
      { maxX: activeScreen.grid.columns, maxY: activeScreen.grid.rows },
    );
    if (!result.ok) {
      setNotice("That block edge cannot move farther");
      return;
    }
    updateActiveScreen(
      (screen) => ({
        ...screen,
        blocks: screen.blocks.map((candidate) =>
          candidate.id === block.id
            ? {
                ...candidate,
                x: result.frame.x,
                y: result.frame.y,
                  w: result.frame.width,
                  h: result.frame.height,
                  unionCells: result.relativeCells,
                  points:
                    candidate.tool === "pen"
                      ? undefined
                      : candidate.points,
              }
            : candidate,
        ),
      }),
        "Block boundary reshaped",
    );
  };

  const editArrowFromKeyboard = (
    block: StudioBlock,
    edit:
      | { mode: "endpoint"; endpoint: "start" | "end"; dx: number; dy: number }
      | { mode: "segment"; segmentIndex: number; delta: number },
  ) => {
    if (!activeScreen) return;
    const route = block.points?.length
      ? block.points
      : [
          { x: 0, y: 0 },
          { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
        ];
    const absolutePoints = route.map((point) => ({
      x: block.x + point.x,
      y: block.y + point.y,
    }));
    const halfPath = absolutePoints.map((point) => ({
      x2: point.x * 2 + 1,
      y2: point.y * 2 + 1,
    }));
    try {
      const moved =
        edit.mode === "endpoint"
          ? moveArrowEndpoint(
              halfPath,
              edit.endpoint,
              (() => {
                const endpoint =
                  edit.endpoint === "start"
                    ? halfPath[0]
                    : halfPath[halfPath.length - 1];
                return {
                  x2: endpoint.x2 + edit.dx * 2,
                  y2: endpoint.y2 + edit.dy * 2,
                };
              })(),
            )
          : moveArrowSegmentWithBend(
              halfPath,
              edit.segmentIndex,
              edit.delta * 2,
            );
      if (
        moved.some(
          (point) =>
            point.x2 < 1 ||
            point.y2 < 1 ||
            point.x2 > activeScreen.grid.columns * 2 - 1 ||
            point.y2 > activeScreen.grid.rows * 2 - 1 ||
            point.x2 % 2 === 0 ||
            point.y2 % 2 === 0,
        )
      ) {
        setNotice("That arrow handle cannot move farther");
        return;
      }
      const reframed = reframePath(
        moved.map((point) => ({
          x: (point.x2 - 1) / 2,
          y: (point.y2 - 1) / 2,
        })),
      );
      updateActiveScreen(
        (screen) => ({
          ...screen,
          blocks: screen.blocks.map((candidate) =>
            candidate.id === block.id
              ? {
                  ...candidate,
                  x: reframed.frame.x,
                  y: reframed.frame.y,
                  w: reframed.frame.width,
                  h: reframed.frame.height,
                  points: reframed.points,
                  parentId: undefined,
                }
              : candidate,
          ),
        }),
        edit.mode === "endpoint"
          ? "Arrow endpoint moved"
          : "Arrow segment rerouted",
      );
    } catch {
      setNotice("That arrow handle cannot move farther");
    }
  };

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const active = interactionRef.current;
      const screen = projectRef.current.screens.find(
        (item) => item.id === projectRef.current.activeScreenId,
      );
      if (!active || !screen) return;
      if (active.mode === "union-edge") {
        const position = pointToGridPosition(event.clientX, event.clientY);
        if (!position) return;
        const currentNormal =
          active.run.axis === "horizontal" ? position.y : position.x;
        const outward =
          active.run.side === "n" || active.run.side === "w"
            ? active.startNormal - currentNormal
            : currentNormal - active.startNormal;
        const result = resizeUnionBoundary(
          active.originalCells,
          active.run,
          Math.round(outward),
          { maxX: screen.grid.columns, maxY: screen.grid.rows },
        );
        if (!result.ok) return;
        updateActiveScreen(
          (current) => ({
            ...current,
            blocks: current.blocks.map((block) =>
              block.id === active.blockId
                ? {
                    ...block,
                    x: result.frame.x,
                    y: result.frame.y,
                    w: result.frame.width,
                    h: result.frame.height,
                    unionCells: result.relativeCells,
                    points:
                      block.tool === "pen"
                        ? undefined
                        : block.points,
                  }
                : block,
            ),
          }),
          undefined,
          false,
        );
        return;
      }

      const position = pointToGridPosition(event.clientX, event.clientY);
      if (!position) return;
      const cell = gridCellFromPosition(
        position,
        screen.grid.columns,
        screen.grid.rows,
      );

      if (active.mode === "marquee") {
        const updated = { ...active, current: cell };
        const rect = normalizeRect(active.start, cell);
        const hits = blockIdsIntersectingRect(screen.blocks, rect);
        const selection = active.additive
          ? [...new Set([...active.originalSelectedIds, ...hits])]
          : hits;
        interactionRef.current = updated;
        setInteraction(updated);
        setPreviewRect(rect);
        setSelectedIds(selection);
        return;
      }

      if (
        active.mode === "arrow-endpoint" ||
        active.mode === "arrow-segment"
      ) {
        const halfPath: HalfGridPoint[] = active.originalPoints.map((point) => ({
          x2: point.x * 2 + 1,
          y2: point.y * 2 + 1,
        }));
        try {
          let moved: HalfGridPoint[];
          if (active.mode === "arrow-endpoint") {
            moved = moveArrowEndpoint(halfPath, active.endpoint, {
              x2: cell.x * 2 + 1,
              y2: cell.y * 2 + 1,
            });
          } else {
            const segmentStart = active.originalPoints[active.segmentIndex];
            const segmentEnd = active.originalPoints[active.segmentIndex + 1];
            const currentNormal =
              segmentStart.y === segmentEnd.y ? position.y : position.x;
            moved = moveArrowSegmentWithBend(
              halfPath,
              active.segmentIndex,
              Math.round(currentNormal - active.startNormal) * 2,
            );
          }
          if (
            moved.some(
              (point) =>
                point.x2 < 1 ||
                point.y2 < 1 ||
                point.x2 > screen.grid.columns * 2 - 1 ||
                point.y2 > screen.grid.rows * 2 - 1,
            )
          ) {
            return;
          }
          const absolutePoints = moved.map((point) => ({
            x: (point.x2 - 1) / 2,
            y: (point.y2 - 1) / 2,
          }));
          const reframed = reframePath(absolutePoints);
          updateActiveScreen(
            (current) => ({
              ...current,
              blocks: current.blocks.map((block) =>
                block.id === active.blockId
                  ? {
                      ...block,
                      x: reframed.frame.x,
                      y: reframed.frame.y,
                      w: reframed.frame.width,
                      h: reframed.frame.height,
                      points: reframed.points,
                      parentId: undefined,
                    }
                  : block,
              ),
            }),
            undefined,
            false,
          );
        } catch {
          return;
        }
        return;
      }

      if (active.mode === "draw") {
        const updated = { ...active, current: cell };
        interactionRef.current = updated;
        setInteraction(updated);
        setPreviewRect(
          active.tool === "arrow" ? null : normalizeRect(active.start, cell),
        );
        return;
      }

      if (active.mode === "move") {
        const dx = cell.x - active.start.x;
        const dy = cell.y - active.start.y;
        let minX = 0;
        let minY = 0;
        let maxX = screen.grid.columns;
        let maxY = screen.grid.rows;
        active.blockIds.forEach((id) => {
          const original = active.original[id];
          if (!original) return;
          minX = Math.max(minX, -original.x);
          minY = Math.max(minY, -original.y);
          maxX = Math.min(maxX, screen.grid.columns - original.x - original.w);
          maxY = Math.min(maxY, screen.grid.rows - original.y - original.h);
        });
        const safeDx = clamp(dx, minX, maxX);
        const safeDy = clamp(dy, minY, maxY);
        updateActiveScreen(
          (current) => ({
            ...current,
            blocks: current.blocks.map((block) => {
              const original = active.original[block.id];
              return original
                ? { ...block, x: original.x + safeDx, y: original.y + safeDy }
                : block;
            }),
          }),
          undefined,
          false,
        );
        return;
      }

      const vertex = gridVertexFromPosition(
        position,
        screen.grid.columns,
        screen.grid.rows,
      );
      const dx = vertex.x - active.start.x;
      const dy = vertex.y - active.start.y;
      const { original, handle } = active;
      updateActiveScreen(
        (current) =>
          resizeBlockFromAnchorWithinParent(
            current,
            active.blockId,
            original,
            handle,
            dx,
            dy,
          ),
        undefined,
        false,
      );
    };

    const onPointerUp = (event: PointerEvent) => {
      const active = interactionRef.current;
      if (!active) return;
      if (active.mode === "marquee") {
        interactionRef.current = null;
        setInteraction(null);
        setPreviewRect(null);
        const finalRect = normalizeRect(active.start, active.current);
        const currentBlocks =
          projectRef.current.screens.find(
            (screen) => screen.id === projectRef.current.activeScreenId,
          )?.blocks ?? [];
        const hits = blockIdsIntersectingRect(currentBlocks, finalRect);
        const selectedCount = active.additive
          ? new Set([...active.originalSelectedIds, ...hits]).size
          : hits.length;
        setNotice(
          selectedCount
            ? `${selectedCount} element${selectedCount === 1 ? "" : "s"} selected`
            : "Selection cleared",
        );
        return;
      }
      if (active.mode === "draw") {
        const currentScreen = projectRef.current.screens.find(
          (screen) => screen.id === projectRef.current.activeScreenId,
        );
        if (currentScreen) {
          const sourcePoints =
            active.tool === "pen"
              ? active.points.filter(
                  (point, index, points) =>
                    index === 0 ||
                    point.x !== points[index - 1].x ||
                    point.y !== points[index - 1].y,
                )
              : active.tool === "arrow"
                ? arrowRouteBetweenCells(active.start, active.current).filter(
                    (point, index, points) =>
                      index === 0 ||
                      point.x !== points[index - 1].x ||
                      point.y !== points[index - 1].y,
                  )
                : [];
          const rect =
            sourcePoints.length > 0
              ? {
                  x: Math.min(...sourcePoints.map((point) => point.x)),
                  y: Math.min(...sourcePoints.map((point) => point.y)),
                  w:
                    Math.max(...sourcePoints.map((point) => point.x)) -
                    Math.min(...sourcePoints.map((point) => point.x)) +
                    1,
                  h:
                    Math.max(...sourcePoints.map((point) => point.y)) -
                    Math.min(...sourcePoints.map((point) => point.y)) +
                    1,
                }
              : normalizeRect(active.start, active.current);
          const relativePoints = sourcePoints.map((point) => ({
            x: point.x - rect.x,
            y: point.y - rect.y,
          }));
          if (
            active.tool === "arrow" &&
            new Set(relativePoints.map((point) => `${point.x}:${point.y}`)).size < 2
          ) {
            historyRef.current.pop();
            futureRef.current = futureBeforeInteractionRef.current;
            futureBeforeInteractionRef.current = [];
            setNotice("Drag arrows across at least two grid cells");
            interactionRef.current = null;
            setInteraction(null);
            setPreviewRect(null);
            syncHistoryAvailability();
            return;
          }
          if (
            active.tool === "pen" &&
            (new Set(relativePoints.map((point) => `${point.x}:${point.y}`)).size < 3 ||
              polygonArea(relativePoints) < 0.5 ||
              polygonSelfIntersects(relativePoints))
          ) {
            historyRef.current.pop();
            futureRef.current = futureBeforeInteractionRef.current;
            futureBeforeInteractionRef.current = [];
            setNotice(
              polygonSelfIntersects(relativePoints)
                ? "Pen shapes cannot cross themselves"
                : "Pen shapes need three non-collinear grid points",
            );
            interactionRef.current = null;
            setInteraction(null);
            setPreviewRect(null);
            syncHistoryAvailability();
            return;
          }
          const block = createBlock(
            active.tool,
            rect,
            currentScreen.blocks,
            relativePoints.length ? relativePoints : undefined,
            event.altKey,
          );
          updateActiveScreen(
            (screen) => ({ ...screen, blocks: [...screen.blocks, block] }),
            `${active.tool === "block" ? "Block" : blockLabel(block)} added`,
            false,
          );
          setSelectedIds([block.id]);
          if (active.tool === "text") {
            setPendingTextEditId(block.id);
            openDrawer("right");
          }
        }
      } else if (active.mode === "move") {
        const currentScreen = projectRef.current.screens.find(
          (screen) => screen.id === projectRef.current.activeScreenId,
        );
        const moved = active.blockIds.some((id) => {
          const block = currentScreen?.blocks.find((candidate) => candidate.id === id);
          const original = active.original[id];
          return Boolean(
            block &&
              original &&
              (block.x !== original.x || block.y !== original.y),
          );
        });
        if (!moved) {
          historyRef.current.pop();
          futureRef.current = futureBeforeInteractionRef.current;
          futureBeforeInteractionRef.current = [];
          if (active.altCycleIds?.length) {
            const selectedIndex = active.altCycleIds.findIndex((id) =>
              active.rootIds.includes(id),
            );
            const nextId =
              active.altCycleIds[
                (selectedIndex + 1 + active.altCycleIds.length) %
                  active.altCycleIds.length
              ];
            const next = currentScreen?.blocks.find((block) => block.id === nextId);
            if (next) {
              setSelectedIds([next.id]);
              setNotice(`Selected ${blockLabel(next)} in stack`);
            }
          } else {
            setNotice("Selected");
          }
          interactionRef.current = null;
          setInteraction(null);
          setPreviewRect(null);
          syncHistoryAvailability();
          return;
        }
        updateActiveScreen(
          (screen) => {
            const nextBlocks = screen.blocks.map((block) => {
              if (!active.rootIds.includes(block.id)) return block;
              const descendants = getDescendantIds(screen, block.id);
              const parent = event.altKey || block.tool === "arrow"
                ? undefined
                : screen.blocks
                    .filter(
                      (candidate) =>
                        !descendants.has(candidate.id) &&
                        !active.blockIds.includes(candidate.id) &&
                        blockCanContainChildren(candidate) &&
                        rectContains(candidate, block),
                    )
                    .sort((a, b) => blockArea(a) - blockArea(b))[0];
              return { ...block, parentId: parent?.id };
            });
            return {
              ...screen,
              blocks: normalizeSemanticHierarchy(nextBlocks),
            };
          },
          undefined,
          false,
        );
        setNotice("Moved on grid");
      } else if (active.mode === "resize") {
        const current = projectRef.current.screens
          .find((screen) => screen.id === projectRef.current.activeScreenId)
          ?.blocks.find((block) => block.id === active.blockId);
        const changed =
          current &&
          (current.x !== active.original.x ||
            current.y !== active.original.y ||
            current.w !== active.original.w ||
            current.h !== active.original.h);
        if (!changed) {
          historyRef.current.pop();
          futureRef.current = futureBeforeInteractionRef.current;
          futureBeforeInteractionRef.current = [];
          setNotice("Selected");
          interactionRef.current = null;
          setInteraction(null);
          setPreviewRect(null);
          syncHistoryAvailability();
          return;
        }
        setNotice("Resized on grid");
      } else if (active.mode === "union-edge") {
        const current = projectRef.current.screens
          .find((screen) => screen.id === projectRef.current.activeScreenId)
          ?.blocks.find((block) => block.id === active.blockId);
        const currentCells = current?.unionCells?.map(
          (cell) => `${current.x + cell.x}:${current.y + cell.y}`,
        );
        const originalCells = active.originalCells.map(
          (cell) => `${cell.x}:${cell.y}`,
        );
        if (
          !currentCells ||
          currentCells.length === originalCells.length &&
            currentCells.every((cell) => originalCells.includes(cell))
        ) {
          historyRef.current.pop();
          futureRef.current = futureBeforeInteractionRef.current;
          futureBeforeInteractionRef.current = [];
          setNotice("Block edge selected");
          interactionRef.current = null;
          setInteraction(null);
          syncHistoryAvailability();
          return;
        }
        setNotice("Block boundary reshaped");
      } else {
        const current = projectRef.current.screens
          .find((screen) => screen.id === projectRef.current.activeScreenId)
          ?.blocks.find((block) => block.id === active.blockId);
        const currentPoints = current?.points?.map(
          (point) => `${current.x + point.x}:${current.y + point.y}`,
        );
        const originalPoints = active.originalPoints.map(
          (point) => `${point.x}:${point.y}`,
        );
        if (
          !currentPoints ||
          (currentPoints.length === originalPoints.length &&
            currentPoints.every((point, index) => point === originalPoints[index]))
        ) {
          historyRef.current.pop();
          futureRef.current = futureBeforeInteractionRef.current;
          futureBeforeInteractionRef.current = [];
          setNotice("Arrow path selected");
          interactionRef.current = null;
          setInteraction(null);
          syncHistoryAvailability();
          return;
        }
        setNotice(
          active.mode === "arrow-endpoint"
            ? "Arrow endpoint moved"
            : "Arrow segment rerouted",
        );
      }
      interactionRef.current = null;
      futureBeforeInteractionRef.current = [];
      setSaveStatus("saving");
      setInteraction(null);
      setPreviewRect(null);
      syncHistoryAvailability();
    };
    const onPointerCancel = () => {
      cancelActiveInteraction();
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [
    cancelActiveInteraction,
    openDrawer,
    pointToGridPosition,
    syncHistoryAvailability,
    updateActiveScreen,
  ]);

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const deleteIds = allDescendants(selectedIds);
    const descendantIds = deleteIds.filter((id) => !selectedIds.includes(id));
    if (descendantIds.length) {
      setPendingDelete({
        selectedIds: [...selectedIds],
        descendantIds,
      });
      setNotice(
        `${descendantIds.length} nested element${descendantIds.length === 1 ? "" : "s"} inside`,
      );
      return;
    }
    updateActiveScreen(
      (screen) => ({
        ...screen,
        blocks: screen.blocks.filter((block) => !selectedIds.includes(block.id)),
      }),
      `${selectedIds.length} element${selectedIds.length === 1 ? "" : "s"} removed`,
    );
    setSelectedIds([]);
  }, [allDescendants, selectedIds, updateActiveScreen]);

  const finishPendingDelete = useCallback(
    (mode: "all" | "keep" | "cancel") => {
      const pending = pendingDelete;
      setPendingDelete(null);
      if (!pending || mode === "cancel") {
        setNotice("Deletion cancelled");
        window.requestAnimationFrame(() => canvasRef.current?.focus());
        return;
      }
      const selected = new Set(pending.selectedIds);
      const deleting =
        mode === "all"
          ? new Set([...pending.selectedIds, ...pending.descendantIds])
          : selected;
      updateActiveScreen(
        (screen) => {
          const byId = new Map(screen.blocks.map((block) => [block.id, block]));
          const blocks = screen.blocks
            .filter((block) => !deleting.has(block.id))
            .map((block) => {
              if (mode !== "keep" || !block.parentId || !deleting.has(block.parentId)) {
                return block;
              }
              let parentId: string | undefined = block.parentId;
              while (parentId && deleting.has(parentId)) {
                parentId = byId.get(parentId)?.parentId;
              }
              return { ...block, parentId };
            });
          return { ...screen, blocks: normalizeSemanticHierarchy(blocks) };
        },
        mode === "all"
          ? `${deleting.size} elements removed`
          : `${selected.size} element${selected.size === 1 ? "" : "s"} removed; nested elements kept`,
      );
      setSelectedIds([]);
      window.requestAnimationFrame(() => canvasRef.current?.focus());
    },
    [pendingDelete, updateActiveScreen],
  );

  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selectedIds.length || !activeScreen) return;
      updateActiveScreen(
        (screen) => nudgeBlocksWithinGrid(screen, selectedIds, dx, dy),
        "Nudged on grid",
      );
    },
    [activeScreen, selectedIds, updateActiveScreen],
  );

  const resizeSelectedByKeyboard = useCallback(
    (dw: number, dh: number) => {
      if (!primaryBlock || !activeScreen) return;
      if (!isResizableBlock(primaryBlock)) {
        setNotice("This shape keeps its authored geometry");
        return;
      }
      updateActiveScreen(
        (screen) =>
          resizeBlockByDeltaWithinParent(screen, primaryBlock.id, dw, dh),
        "Resized on grid",
      );
    },
    [activeScreen, primaryBlock, updateActiveScreen],
  );

  const duplicateSelected = useCallback(() => {
    if (!selectedIds.length || !activeScreen) return;
    const result = duplicateBlocksWithinBounds(
      activeScreen,
      selectedIds,
      () => makeId("block"),
    );
    updateActiveScreen(() => result.screen, "Selection duplicated");
    setSelectedIds(result.copiedIds);
  }, [activeScreen, selectedIds, updateActiveScreen]);

  const reorderSelected = useCallback(
    (direction: "back" | "front") => {
      if (!selectedIds.length) return;
      updateActiveScreen(
        (screen) => {
          const nextBlocks = [...screen.blocks];
          const parentLevels = new Set(
            screen.blocks
              .filter((block) => selectedIds.includes(block.id))
              .map((block) => block.parentId ?? "__top_level__"),
          );
          parentLevels.forEach((parentLevel) => {
            const indices = screen.blocks
              .map((block, index) => ({
                block,
                index,
                level: block.parentId ?? "__top_level__",
              }))
              .filter((item) => item.level === parentLevel)
              .map((item) => item.index);
            const siblings = indices.map((index) => screen.blocks[index]);
            const selected = siblings.filter((block) => selectedIds.includes(block.id));
            const others = siblings.filter((block) => !selectedIds.includes(block.id));
            const reordered =
              direction === "front" ? [...others, ...selected] : [...selected, ...others];
            indices.forEach((index, siblingIndex) => {
              nextBlocks[index] = reordered[siblingIndex];
            });
          });
          return { ...screen, blocks: nextBlocks };
        },
        direction === "front" ? "Brought to front" : "Sent to back",
      );
    },
    [selectedIds, updateActiveScreen],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (interactionRef.current && event.key !== "Escape") {
        event.preventDefault();
        return;
      }
      if (pendingDelete && event.key === "Escape") {
        event.preventDefault();
        finishPendingDelete("cancel");
        return;
      }
      if (helpOpen && event.key === "Escape") {
        event.preventDefault();
        setHelpOpen(false);
        return;
      }
      if (openScreenMenuId && event.key === "Escape") {
        event.preventDefault();
        closeScreenMenu();
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (event.key === "Backspace" && penDraftRef.current) {
        event.preventDefault();
        const draft = penDraftRef.current;
        if (draft.vertices.length <= 1) {
          penDraftRef.current = null;
          setPenDraft(null);
          setNotice("Pen draft cancelled");
        } else {
          const next = { ...draft, vertices: draft.vertices.slice(0, -1) };
          penDraftRef.current = next;
          setPenDraft(next);
          setNotice("Last pen point removed");
        }
        return;
      }
      if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && key === "d") {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelected();
        return;
      }
      if (event.key === "[") {
        event.preventDefault();
        reorderSelected("back");
        return;
      }
      if (event.key === "]") {
        event.preventDefault();
        reorderSelected("front");
        return;
      }
      if (event.key === "Escape") {
        if (penDraftRef.current) {
          penDraftRef.current = null;
          setPenDraft(null);
          setNotice("Pen draft cancelled");
          return;
        }
        if (cancelActiveInteraction()) return;
        if (compact && (leftOpen || rightOpen)) {
          if (leftOpen) closeDrawer("left");
          else closeDrawer("right");
          return;
        }
        if (tool !== "select") {
          setTool("select");
          setNotice("Select tool active");
          return;
        }
        if (selectedIds.length) {
          const selected = activeScreen?.blocks.find(
            (block) => block.id === selectedIds[selectedIds.length - 1],
          );
          if (selected?.parentId) {
            setSelectedIds([selected.parentId]);
            setNotice("Parent block selected");
          } else {
            setSelectedIds([]);
            setNotice("Selection cleared");
          }
        }
        return;
      }
      if (event.key.startsWith("Arrow") && selectedIds.length) {
        event.preventDefault();
        if (event.shiftKey) {
          if (event.key === "ArrowLeft") resizeSelectedByKeyboard(-1, 0);
          if (event.key === "ArrowRight") resizeSelectedByKeyboard(1, 0);
          if (event.key === "ArrowUp") resizeSelectedByKeyboard(0, -1);
          if (event.key === "ArrowDown") resizeSelectedByKeyboard(0, 1);
        } else {
          if (event.key === "ArrowLeft") nudgeSelected(-1, 0);
          if (event.key === "ArrowRight") nudgeSelected(1, 0);
          if (event.key === "ArrowUp") nudgeSelected(0, -1);
          if (event.key === "ArrowDown") nudgeSelected(0, 1);
        }
        return;
      }
      const shortcuts: Partial<Record<string, Tool>> = {
        v: "select",
        b: "block",
        t: "text",
        a: "arrow",
        p: "pen",
      };
      if (!mod && shortcuts[key]) chooseTool(shortcuts[key] as Tool);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cancelActiveInteraction,
    activeScreen,
    chooseTool,
    closeDrawer,
    closeScreenMenu,
    compact,
    deleteSelected,
    duplicateSelected,
    finishPendingDelete,
    helpOpen,
    leftOpen,
    nudgeSelected,
    openScreenMenuId,
    pendingDelete,
    redo,
    reorderSelected,
    resizeSelectedByKeyboard,
    rightOpen,
    selectedIds,
    tool,
    undo,
  ]);

  const focusNewActiveScreen = (screenId: string) => {
    if (compact) closeDrawer("left", false);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (compact) canvasRef.current?.focus();
        else screenSelectRefs.current.get(screenId)?.focus();
      });
    });
  };

  const addScreen = () => {
    const id = makeId("screen");
    commit(
      (current) => {
        const template =
          current.screens.find((screen) => screen.id === current.activeScreenId) ??
          current.screens[0];
        return {
          activeScreenId: id,
          screens: [
            ...current.screens,
            {
              id,
              name: `Screen ${current.screens.length + 1}`,
              intent: "",
              blocks: [],
              grid: { ...(template?.grid ?? DEFAULT_GRID) },
            },
          ],
        };
      },
      "New screen added",
    );
    resetCanvasTransientState();
    setSelectedIds([]);
    focusNewActiveScreen(id);
  };

  const duplicateScreen = (screenId: string) => {
    setOpenScreenMenuId(null);
    const source = project.screens.find((screen) => screen.id === screenId);
    if (!source) return;
    const id = makeId("screen");
    const idMap = new Map(source.blocks.map((block) => [block.id, makeId("block")]));
    const blocks = source.blocks.map((block) => ({
      ...block,
      id: idMap.get(block.id) as string,
      parentId: block.parentId ? idMap.get(block.parentId) : undefined,
    }));
    commit(
      (current) => ({
        activeScreenId: id,
        screens: current.screens.flatMap((screen) =>
          screen.id === screenId
            ? [
                screen,
                {
                  ...source,
                  id,
                  name: `${source.name} copy`,
                  blocks,
                },
              ]
            : [screen],
        ),
      }),
      "Screen duplicated",
    );
    resetCanvasTransientState();
    setSelectedIds([]);
    focusNewActiveScreen(id);
  };

  const beginRenameScreen = (screenId: string) => {
    const screen = project.screens.find((item) => item.id === screenId);
    if (!screen) return;
    setOpenScreenMenuId(null);
    setRenamingScreenId(screenId);
    setRenamingScreenName(screen.name);
  };

  const finishRenameScreen = (screenId: string, rawName: string) => {
    const screen = projectRef.current.screens.find((item) => item.id === screenId);
    const nextName = rawName.trim();
    setRenamingScreenId(null);
    setRenamingScreenName("");
    if (!screen || !nextName || nextName === screen.name) return;
    commit(
      (current) => ({
        ...current,
        screens: current.screens.map((item) =>
          item.id === screenId ? { ...item, name: nextName } : item,
        ),
      }),
      "Screen renamed",
    );
  };

  const deleteScreen = (screenId: string) => {
    if (project.screens.length === 1) {
      setNotice("A project needs one screen.");
      return;
    }
    const deletedIndex = project.screens.findIndex((screen) => screen.id === screenId);
    const focusTarget =
      project.screens[deletedIndex - 1] ?? project.screens[deletedIndex + 1];
    setOpenScreenMenuId(null);
    commit(
      (current) => {
        const index = current.screens.findIndex((screen) => screen.id === screenId);
        const screens = current.screens.filter((screen) => screen.id !== screenId);
        const fallback = screens[Math.min(Math.max(index - 1, 0), screens.length - 1)];
        return {
          screens,
          activeScreenId:
            current.activeScreenId === screenId
              ? fallback.id
              : current.activeScreenId,
        };
      },
      "Screen removed",
    );
    resetCanvasTransientState();
    setSelectedIds([]);
    window.requestAnimationFrame(() => {
      if (focusTarget) screenSelectRefs.current.get(focusTarget.id)?.focus();
    });
  };

  const activateScreen = (screen: StudioScreen) => {
    if (screen.id !== activeScreen.id) {
      setProject((current) => {
        const next = { ...current, activeScreenId: screen.id };
        projectRef.current = next;
        return next;
      });
      resetCanvasTransientState();
      setSaveStatus("saving");
      setNotice(`${screen.name} opened`);
      setSelectedIds([]);
    }
    if (compact) {
      closeDrawer("left", false);
      window.requestAnimationFrame(() => canvasRef.current?.focus());
    }
  };

  const updateGrid = (patch: Partial<GridSettings>, addHistory = true) => {
    if (
      patch.cellSize !== undefined ||
      patch.width !== undefined ||
      patch.height !== undefined ||
      patch.columns !== undefined ||
      patch.rows !== undefined
    ) {
      resetCanvasTransientState();
    }
    updateActiveScreen(
      (screen) => {
        const requested = { ...screen.grid, ...patch };
        const cellSize = clamp(
          Math.round(requested.cellSize ?? DEFAULT_GRID.cellSize),
          24,
          64,
        );
        const grid = {
          ...requested,
          ...gridCountsForCellSize(
            requested.width,
            requested.height,
            cellSize,
          ),
        };
        const fidelityChanged =
          grid.columns !== screen.grid.columns || grid.rows !== screen.grid.rows;
        const densityChanged = cellSize !== screen.grid.cellSize;
        const scaleX = densityChanged ? grid.columns / screen.grid.columns : 1;
        const scaleY = densityChanged ? grid.rows / screen.grid.rows : 1;
        const scaledBlocks = screen.blocks.map((block) => {
            if (!fidelityChanged) return block;
            const minimumWidth =
              block.tool === "arrow" || block.tool === "pen" ? 2 : 1;
            const minimumHeight =
              block.tool === "arrow" || block.tool === "pen" ? 2 : 1;
            const x = clamp(
              Math.round(block.x * scaleX),
              0,
              grid.columns - minimumWidth,
            );
            const y = clamp(
              Math.round(block.y * scaleY),
              0,
              grid.rows - minimumHeight,
            );
            const w = clamp(
              Math.max(minimumWidth, Math.round(block.w * scaleX)),
              minimumWidth,
              grid.columns - x,
            );
            const h = clamp(
              Math.max(minimumHeight, Math.round(block.h * scaleY)),
              minimumHeight,
              grid.rows - y,
            );
            const pointScaleX = w / block.w;
            const pointScaleY = h / block.h;
            const points = normalizeSpecializedPoints(
              block.tool,
              block.points?.map((point) => ({
                x: clamp(
                  Math.round(point.x * pointScaleX),
                  0,
                  block.tool === "pen" && block.pointSpace === "vertices"
                    ? w
                    : w - 1,
                ),
                y: clamp(
                  Math.round(point.y * pointScaleY),
                  0,
                  block.tool === "pen" && block.pointSpace === "vertices"
                    ? h
                    : h - 1,
                ),
              })),
              w,
              h,
              block.pointSpace,
            );
          const unionCells = block.unionCells
              ? [
                  ...new Map(
                    block.unionCells
                      .flatMap((cell) => {
                        const startX = clamp(
                          Math.floor(cell.x * pointScaleX),
                          0,
                          w - 1,
                        );
                        const endX = clamp(
                          Math.ceil((cell.x + 1) * pointScaleX) - 1,
                          startX,
                          w - 1,
                        );
                        const startY = clamp(
                          Math.floor(cell.y * pointScaleY),
                          0,
                          h - 1,
                        );
                        const endY = clamp(
                          Math.ceil((cell.y + 1) * pointScaleY) - 1,
                          startY,
                          h - 1,
                        );
                        const expanded: GridCell[] = [];
                        for (let cellY = startY; cellY <= endY; cellY += 1) {
                          for (let cellX = startX; cellX <= endX; cellX += 1) {
                            expanded.push({ x: cellX, y: cellY });
                          }
                        }
                        return expanded;
                      })
                      .map((scaled) => [
                        `${scaled.x}:${scaled.y}`,
                        scaled,
                      ] as const),
                  ).values(),
                ]
              : undefined;
            return {
              ...block,
              x,
              y,
              w,
              h,
              points:
                block.tool === "pen" && unionCells?.length
                  ? undefined
                  : points,
              unionCells,
            };
          });
        if (fidelityChanged) {
          // Independent rounding can otherwise leave a child one cell outside
          // its parent. Repair the tree parent-first while preserving size when
          // possible and shrinking only when the parent is smaller.
          const byId = new Map(scaledBlocks.map((block) => [block.id, block]));
          for (let pass = 0; pass < scaledBlocks.length; pass += 1) {
            let changed = false;
            scaledBlocks.forEach((block, index) => {
              const parent = block.parentId ? byId.get(block.parentId) : undefined;
              if (!parent) return;
              const w = Math.min(block.w, parent.w);
              const h = Math.min(block.h, parent.h);
              const x = clamp(block.x, parent.x, parent.x + parent.w - w);
              const y = clamp(block.y, parent.y, parent.y + parent.h - h);
              if (x !== block.x || y !== block.y || w !== block.w || h !== block.h) {
                const repaired = {
                  ...block,
                  x,
                  y,
                  w,
                  h,
                  points: normalizeSpecializedPoints(
                    block.tool,
                    block.tool === "pen" && block.unionCells?.length
                      ? undefined
                      : block.points?.map((point) => ({
                          x: clamp(
                            point.x,
                            0,
                            block.tool === "pen" &&
                              block.pointSpace === "vertices"
                              ? w
                              : w - 1,
                          ),
                          y: clamp(
                            point.y,
                            0,
                            block.tool === "pen" &&
                              block.pointSpace === "vertices"
                              ? h
                              : h - 1,
                          ),
                        })),
                    w,
                    h,
                    block.pointSpace,
                  ),
                  unionCells: block.unionCells
                    ?.filter((cell) => cell.x < w && cell.y < h)
                    .map((cell) => ({ ...cell })),
                };
                scaledBlocks[index] = repaired;
                byId.set(repaired.id, repaired);
                changed = true;
              }
            });
            if (!changed) break;
          }
        }
        return {
          ...screen,
          grid,
          blocks: scaledBlocks,
        };
      },
      patch.cellSize !== undefined
        ? "Cell size updated"
        : patch.width !== undefined || patch.height !== undefined
          ? "Canvas and grid resized"
        : "Grid settings updated",
      addHistory,
    );
  };

  const updateSelectedBlocks = (
    patch: Partial<StudioBlock>,
    message: string,
    addHistory = true,
  ) => {
    if (!selectedIds.length) return;
    updateActiveScreen(
      (screen) => ({
        ...screen,
        blocks: screen.blocks.map((block) =>
          selectedIds.includes(block.id) ? { ...block, ...patch } : block,
        ),
      }),
      message,
      addHistory,
    );
  };

  const updateSelectedBlockKind = (kind: BlockKind) => {
    if (!selectedIds.length) return;
    updateActiveScreen(
      (screen) => ({
        ...screen,
        blocks: applySemanticBlockKind(
          screen.blocks,
          selectedIds,
          kind,
        ),
      }),
      `Changed to ${kind === "plain" ? "Block" : blockHtmlTag(kind)}`,
    );
  };

  const beginInspectorEdit = () => {
    if (!inspectorEditStartRef.current) {
      inspectorEditStartRef.current = cloneProject(projectRef.current);
    }
  };

  const finishInspectorEdit = (message: string) => {
    const start = inspectorEditStartRef.current;
    inspectorEditStartRef.current = null;
    if (!start || JSON.stringify(start) === JSON.stringify(projectRef.current)) return;
    historyRef.current.push(start);
    if (historyRef.current.length > 80) historyRef.current.shift();
    futureRef.current = [];
    setSaveStatus("saving");
    setHistoryAvailability({ canUndo: true, canRedo: false });
    setNotice(message);
  };

  const updatePrimaryGeometry = (key: "x" | "y" | "w" | "h", rawValue: number) => {
    if (!primaryBlock || !Number.isFinite(rawValue)) return;
    updateActiveScreen(
      (screen) => {
        const current = screen.blocks.find((block) => block.id === primaryBlock.id);
        if (!current) return screen;
        const descendants = getDescendantIds(screen, current.id);
        const movingIds = new Set([current.id, ...descendants]);
        const moving = screen.blocks.filter((block) => movingIds.has(block.id));
        const parent = current.parentId
          ? screen.blocks.find((block) => block.id === current.parentId)
          : undefined;

        if (key === "x" || key === "y") {
          const desiredModelCoordinate = Math.round(rawValue) - 1;
          const desiredDelta = desiredModelCoordinate - current[key];
          const axisStart = key;
          const axisSize = key === "x" ? "w" : "h";
          const gridLimit =
            key === "x" ? screen.grid.columns : screen.grid.rows;
          const minimumDelta = -Math.min(...moving.map((block) => block[axisStart]));
          const maximumDelta = Math.min(
            ...moving.map(
              (block) => gridLimit - block[axisStart] - block[axisSize],
            ),
          );
          const parentMinimum = parent
            ? parent[axisStart] - current[axisStart]
            : minimumDelta;
          const parentMaximum = parent
            ? parent[axisStart] +
              parent[axisSize] -
              current[axisStart] -
              current[axisSize]
            : maximumDelta;
          const delta = clamp(
            desiredDelta,
            Math.max(minimumDelta, parentMinimum),
            Math.min(maximumDelta, parentMaximum),
          );
          return {
            ...screen,
            blocks: screen.blocks.map((block) =>
              movingIds.has(block.id)
                ? { ...block, [axisStart]: block[axisStart] + delta }
                : block,
            ),
          };
        }

        if (!isResizableBlock(current)) return screen;
        const childBlocks = screen.blocks.filter((block) => descendants.has(block.id));
        const minimumSize = childBlocks.length
          ? Math.max(
              ...childBlocks.map(
                (block) =>
                  block[key === "w" ? "x" : "y"] +
                  block[key] -
                  current[key === "w" ? "x" : "y"],
              ),
            )
          : 1;
        const axisStart = key === "w" ? "x" : "y";
        const gridLimit =
          key === "w" ? screen.grid.columns : screen.grid.rows;
        const parentLimit = parent
          ? parent[axisStart] + parent[key] - current[axisStart]
          : gridLimit - current[axisStart];
        const size = clamp(
          Math.round(rawValue),
          Math.max(1, minimumSize),
          Math.min(gridLimit - current[axisStart], parentLimit),
        );
        return {
          ...screen,
          blocks: screen.blocks.map((block) =>
            block.id === current.id ? { ...block, [key]: size } : block,
          ),
        };
      },
      "Position updated",
    );
  };

  const unionSelection = () => {
    if (!unionReadiness.allowed) {
      setNotice(unionReadiness.reason);
      return;
    }
    if (selectedBlocks.length < 2 || !activeScreen) {
      setNotice("Select two or more blocks to union");
      return;
    }
    if (selectedBlocks.some((block) => block.tool !== "block")) {
      setNotice("Union works with blocks only");
      return;
    }
    const parentLevels = new Set(
      selectedBlocks.map((block) => block.parentId ?? "__top_level__"),
    );
    if (parentLevels.size !== 1) {
      setNotice("Union requires blocks on the same nesting level");
      return;
    }
    if (
      selectedBlocks.some(
        (block) => getDescendantIds(activeScreen, block.id).size > 0,
      )
    ) {
      setNotice("Union requires leaf blocks without nested children");
      return;
    }
    const left = Math.min(...selectedBlocks.map((block) => block.x));
    const top = Math.min(...selectedBlocks.map((block) => block.y));
    const right = Math.max(...selectedBlocks.map((block) => block.x + block.w));
    const bottom = Math.max(...selectedBlocks.map((block) => block.y + block.h));
    const occupied = new Set<string>();
    selectedBlocks.forEach((block) => {
      if (block.kind === "compound" && block.unionCells?.length) {
        block.unionCells.forEach((cell) => {
          occupied.add(`${block.x + cell.x - left}:${block.y + cell.y - top}`);
        });
        return;
      }
      for (let x = block.x; x < block.x + block.w; x += 1) {
        for (let y = block.y; y < block.y + block.h; y += 1) {
          occupied.add(`${x - left}:${y - top}`);
        }
      }
    });
    const normalizedOccupied = new Set(
      [...occupied].map((key) => {
        const [x, y] = key.split(":").map(Number);
        return `${x}:${y}`;
      }),
    );
    if (!unionCellsAreConnected(normalizedOccupied)) {
      setNotice("Blocks must share an edge or overlap to union");
      return;
    }
    if (
      unionCellsContainHole(
        normalizedOccupied,
        right - left,
        bottom - top,
      )
    ) {
      setNotice("This union would create a hole, which is not supported");
      return;
    }
    const union: StudioBlock = {
      id: makeId("block"),
      x: left,
      y: top,
      w: right - left,
      h: bottom - top,
      tool: "block",
      kind: "compound",
      label: "Union",
      color: primaryBlock?.color ?? "#d9c6a5",
      opacity: primaryBlock?.opacity ?? 28,
      borderColor: primaryBlock?.borderColor ?? "#2e2c28",
      borderWidth: primaryBlock?.borderWidth ?? 1,
      radius: 0,
      parentId: selectedBlocks[0].parentId,
      unionCells: [...occupied].map((key) => {
        const [x, y] = key.split(":").map(Number);
        return { x, y };
      }),
    };
    updateActiveScreen(
      (screen) => ({
        ...screen,
        blocks: [
          ...screen.blocks.filter((block) => !selectedIds.includes(block.id)),
          union,
        ],
      }),
      "Blocks united",
    );
    setSelectedIds([union.id]);
  };

  const fitCanvas = useCallback((announce = true) => {
    const host = canvasScrollRef.current;
    if (!host) return;
    const availableWidth = Math.max(240, host.clientWidth - (compact ? 76 : 192));
    const availableHeight = Math.max(240, host.clientHeight - (compact ? 150 : 192));
    const nextZoom = clamp(
      Math.min(
        availableWidth / activeScreen.grid.width,
        availableHeight / activeScreen.grid.height,
      ),
      0.25,
      1.5,
    );
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
    window.requestAnimationFrame(() => {
      host.scrollTo({
        left: Math.max(0, (host.scrollWidth - host.clientWidth) / 2),
        top: Math.max(0, (host.scrollHeight - host.clientHeight) / 2),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });
    if (announce) setNotice("Canvas fitted");
  }, [activeScreen.grid.height, activeScreen.grid.width, compact]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => fitCanvas(false));
    return () => window.cancelAnimationFrame(frame);
  }, [activeScreen.id, fitCanvas]);

  const onCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!activeScreen) return;
    if (event.target !== event.currentTarget) return;
    if (event.key.startsWith("Arrow")) {
      if (tool === "select") return;
      event.preventDefault();
      event.stopPropagation();
      setKeyboardCursor((current) => {
        const next = {
          x: clamp(
            current.x +
              (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0),
            0,
            tool === "pen"
              ? activeScreen.grid.columns
              : activeScreen.grid.columns - 1,
          ),
          y: clamp(
            current.y +
              (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0),
            0,
            tool === "pen" ? activeScreen.grid.rows : activeScreen.grid.rows - 1,
          ),
        };
        if (next.x === current.x && next.y === current.y) return current;
        setNotice(`Column ${next.x + 1}, row ${next.y + 1}`);
        return next;
      });
      return;
    }
    if (event.key === "Enter" && tool === "pen" && penDraftRef.current) {
      event.preventDefault();
      event.stopPropagation();
      closePenDraft(event.altKey);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && tool === "pen") {
      event.preventDefault();
      event.stopPropagation();
      addPenVertex(keyboardCursor, event.altKey);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && tool !== "select") {
      event.preventDefault();
      event.stopPropagation();
      const desiredWidth = tool === "text" || tool === "arrow" ? 3 : 2;
      const desiredHeight = tool === "text" ? 1 : 2;
      const minimumFootprint =
        tool === "arrow" ? 2 : 1;
      const originX = Math.min(
        keyboardCursor.x,
        activeScreen.grid.columns - minimumFootprint,
      );
      const originY = Math.min(
        keyboardCursor.y,
        activeScreen.grid.rows - minimumFootprint,
      );
      const rect = {
        x: originX,
        y: originY,
        w: Math.max(
          minimumFootprint,
          Math.min(desiredWidth, activeScreen.grid.columns - originX),
        ),
        h: Math.max(
          minimumFootprint,
          Math.min(desiredHeight, activeScreen.grid.rows - originY),
        ),
      };
      const rawPoints =
        tool === "arrow"
          ? [
              { x: 0, y: 0 },
              { x: Math.max(0, rect.w - 1), y: 0 },
              { x: Math.max(0, rect.w - 1), y: Math.max(0, rect.h - 1) },
            ]
          : undefined;
      const points = normalizeSpecializedPoints(
        tool,
        rawPoints,
        rect.w,
        rect.h,
      );
      const block = createBlock(tool, rect, activeScreen.blocks, points);
      updateActiveScreen(
        (screen) => ({ ...screen, blocks: [...screen.blocks, block] }),
        `${blockLabel(block)} added from keyboard`,
      );
      setSelectedIds([block.id]);
      if (tool === "text") {
        setPendingTextEditId(block.id);
        openDrawer("right");
      }
    }
  };

  const exportHtml = () => {
    if (!activeScreen) return;
    const html = buildScreenHtml(activeScreen);
    const filename = `${safeFilename(activeScreen.name)}.html`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    setNotice(`${filename} is ready to share with an agent`);
  };

  const copyAgentNote = async () => {
    if (!activeScreen) return;
    const note = buildAgentHandoffNote(activeScreen);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(note);
      setManualCopyNote(null);
      setNotice(`Agent note copied — attach ${safeFilename(activeScreen.name)}.html`);
    } catch {
      setManualCopyNote(note);
      setNotice("Copy unavailable — select and copy the note below");
    }
  };

  const finishTextAndReturnToCanvas = () => {
    const textId = primaryBlock?.tool === "text" ? primaryBlock.id : null;
    labelInputRef.current?.blur();
    setTool("text");
    closeDrawer("right", false);
    setNotice("Text saved — place another label");
    window.requestAnimationFrame(() => {
      const selectedText = textId
        ? canvasRef.current?.querySelector<HTMLElement>(`[data-testid="block-${textId}"]`)
        : null;
      (selectedText ?? canvasRef.current)?.focus();
    });
  };

  const onCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const draft = penDraftRef.current;
    if (!draft || tool !== "pen") return;
    const hover = pointToVertex(event.clientX, event.clientY);
    if (!hover || (draft.hover?.x === hover.x && draft.hover?.y === hover.y)) return;
    const next = { ...draft, hover };
    penDraftRef.current = next;
    setPenDraft(next);
  };

  const canvasStyle = useMemo(
    () =>
      ({
        width: activeScreen?.grid.width,
        height: activeScreen?.grid.height,
        transform: `scale(${zoom})`,
        "--grid-columns": activeScreen?.grid.columns,
        "--grid-rows": activeScreen?.grid.rows,
        "--grid-gap": `${effectiveGridGap}px`,
        "--grid-cell-size": `${gridMetrics?.cellSize ?? 0}px`,
        "--grid-offset-x": `${gridMetrics?.offsetX ?? 0}px`,
        "--grid-offset-y": `${gridMetrics?.offsetY ?? 0}px`,
        "--grid-width": `${gridMetrics?.gridWidth ?? 0}px`,
        "--grid-height": `${gridMetrics?.gridHeight ?? 0}px`,
        "--canvas-zoom": zoom,
      }) as CSSProperties,
    [activeScreen, effectiveGridGap, gridMetrics, zoom],
  );

  const scaleBoxStyle = useMemo(
    () =>
      ({
        width: `${(activeScreen?.grid.width ?? 0) * zoom}px`,
        height: `${(activeScreen?.grid.height ?? 0) * zoom}px`,
      }) as CSSProperties,
    [activeScreen, zoom],
  );

  if (!activeScreen) return null;

  return (
    <div
      role="main"
      className={[
        "wf-studio",
        leftOpen ? "wf-studio--left-open" : "wf-studio--left-closed",
        rightOpen ? "wf-studio--right-open" : "wf-studio--right-closed",
      ].join(" ")}
      data-testid="wireframe-studio"
    >
      <header className="wf-topbar">
        <div className="wf-brand" aria-label="Inlay home">
          <span className="wf-brand__mark" aria-hidden="true">✣</span>
          <span className="wf-brand__name">Inlay</span>
          <span className="wf-brand__edition">Studio</span>
        </div>
        <div className="wf-document-title">
          <span className="wf-document-title__project">Wireframe</span>
          <span className="wf-document-title__divider" aria-hidden="true">/</span>
          <strong>{activeScreen.name}</strong>
          <span
            className={`wf-document-title__save wf-document-title__save--${saveStatus}`}
            aria-label={
              saveStatus === "saving"
                ? "Saving locally"
                : saveStatus === "unavailable"
                  ? "Local save unavailable"
                  : "Saved locally"
            }
            title={
              saveStatus === "saving"
                ? "Saving locally…"
                : saveStatus === "unavailable"
                  ? "Local save unavailable"
                  : "Saved locally"
            }
          >
            <span aria-hidden="true" />
          </span>
        </div>
        <div className="wf-topbar__actions">
          <button
            className="wf-icon-button"
            type="button"
            onClick={undo}
            disabled={!historyAvailability.canUndo || Boolean(interaction)}
            aria-label="Undo"
            title="Undo (⌘Z)"
          >
            ↶
          </button>
          <button
            className="wf-icon-button"
            type="button"
            onClick={redo}
            disabled={!historyAvailability.canRedo || Boolean(interaction)}
            aria-label="Redo"
            title="Redo (⇧⌘Z)"
          >
            ↷
          </button>
          <span className="wf-topbar__rule" aria-hidden="true" />
          <button
            className="wf-button wf-button--export"
            type="button"
            onClick={exportHtml}
            aria-label="Export HTML"
            title="Download active screen as HTML"
          >
            <span aria-hidden="true">↓</span> Export HTML
          </button>
        </div>
      </header>

      <aside
        className="wf-sidebar wf-sidebar--screens"
        id="wf-screens-panel"
        aria-label="Screens"
        aria-hidden={!leftOpen}
        inert={!leftOpen ? true : undefined}
      >
        <div className="wf-panel-heading">
          <span>Screens</span>
          <span className="wf-panel-heading__actions">
            <button
              ref={leftCloseRef}
              type="button"
              className="wf-icon-button wf-icon-button--small wf-drawer-close"
              onClick={() => closeDrawer("left")}
              aria-label="Close screens panel"
            >
              ×
            </button>
          </span>
        </div>
        <div
          className="wf-screen-list"
          data-testid="screen-list"
          onScroll={openScreenMenuId ? () => closeScreenMenu(false) : undefined}
        >
          {project.screens.map((screen, index) => {
            const menuOpen = openScreenMenuId === screen.id;
            const countLabel = `${screen.blocks.length} element${screen.blocks.length === 1 ? "" : "s"}`;
            const menuId = `wf-screen-menu-${screen.id}`;
            return (
              <div
                className={[
                  "wf-screen-item",
                  screen.id === activeScreen.id ? "wf-screen-item--active" : "",
                ].join(" ")}
                key={screen.id}
              >
                {renamingScreenId === screen.id ? (
                  <div className="wf-screen-item__edit">
                    <span className="wf-screen-item__number">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <input
                      className="wf-screen-item__rename"
                      value={renamingScreenName}
                      aria-label={`Rename ${screen.name}`}
                      autoFocus
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setRenamingScreenName(event.target.value)}
                      onBlur={(event) =>
                        finishRenameScreen(screen.id, event.currentTarget.value)
                      }
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") {
                          event.preventDefault();
                          finishRenameScreen(screen.id, event.currentTarget.value);
                        } else if (event.key === "Escape") {
                          event.preventDefault();
                          setRenamingScreenId(null);
                          setRenamingScreenName("");
                        }
                      }}
                    />
                  </div>
                ) : (
                  <>
                    <button
                      ref={(node) => {
                        if (node) screenSelectRefs.current.set(screen.id, node);
                        else screenSelectRefs.current.delete(screen.id);
                      }}
                      type="button"
                      className="wf-screen-item__select"
                      onClick={() => activateScreen(screen)}
                      aria-current={screen.id === activeScreen.id ? "page" : undefined}
                      data-testid={`screen-${screen.id}`}
                    >
                      <span className="wf-screen-item__number">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="wf-screen-item__name">{screen.name}</span>
                      <span
                        className="wf-screen-item__count"
                        aria-label={countLabel}
                        title={countLabel}
                      >
                        {screen.blocks.length}
                      </span>
                    </button>
                    <button
                      ref={(node) => {
                        if (node) screenMenuTriggerRefs.current.set(screen.id, node);
                        else screenMenuTriggerRefs.current.delete(screen.id);
                      }}
                      type="button"
                      className="wf-screen-item__menu-trigger"
                      onClick={(event) =>
                        toggleScreenMenu(screen.id, event.currentTarget)
                      }
                      aria-label={`Actions for ${screen.name}`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      aria-controls={menuId}
                    >
                      <span aria-hidden="true">•••</span>
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
        {openScreenMenuId && (() => {
          const screen = project.screens.find((item) => item.id === openScreenMenuId);
          if (!screen) return null;
          const deleteReasonId = `wf-screen-delete-reason-${screen.id}`;
          return (
            <div
              ref={screenMenuRef}
              className="wf-screen-item__menu"
              id={`wf-screen-menu-${screen.id}`}
              role="menu"
              aria-label={`${screen.name} actions`}
              style={screenMenuPosition}
              onKeyDown={onScreenMenuKeyDown}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  closeScreenMenu(false);
                }
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => beginRenameScreen(screen.id)}
              >
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => duplicateScreen(screen.id)}
              >
                Duplicate
              </button>
              <button
                type="button"
                role="menuitem"
                aria-disabled={project.screens.length === 1}
                aria-describedby={
                  project.screens.length === 1 ? deleteReasonId : undefined
                }
                onClick={() => deleteScreen(screen.id)}
              >
                Delete
              </button>
              {project.screens.length === 1 && (
                <small id={deleteReasonId}>A project needs one screen.</small>
              )}
            </div>
          );
        })()}
        <button className="wf-add-screen" type="button" onClick={addScreen}>
          <span aria-hidden="true">＋</span> New screen
        </button>
        <div className={`wf-sidebar__footer wf-sidebar__footer--${saveStatus}`} role="status">
          <span className="wf-save-dot" aria-hidden="true" />
          {saveStatus === "saving"
            ? "Saving…"
            : saveStatus === "unavailable"
              ? "Local save unavailable"
              : "Saved locally"}
        </div>
      </aside>

      {compact && (leftOpen || rightOpen) && (
        <button
          type="button"
          className="wf-drawer-scrim"
          onClick={() => (leftOpen ? closeDrawer("left") : closeDrawer("right"))}
          aria-label={`Close ${leftOpen ? "screens" : "inspector"} panel`}
        />
      )}

      <section
        className="wf-workspace"
        aria-label="Wireframe workspace"
        inert={compact && (leftOpen || rightOpen) ? true : undefined}
      >
        <div className="wf-tool-rail" role="group" aria-label="Drawing tools">
          {TOOL_META.map((item) => (
            <button
              type="button"
              key={item.id}
              className={[
                "wf-tool-button",
                tool === item.id ? "wf-tool-button--active" : "",
              ].join(" ")}
              onClick={() => chooseTool(item.id)}
              aria-label={`${item.label} tool`}
              aria-pressed={tool === item.id}
              data-testid={`tool-${item.id}`}
              title={`${item.label} (${item.shortcut})`}
            >
              <span className="wf-tool-button__symbol" aria-hidden="true">{item.symbol}</span>
              <span className="wf-tool-button__label">{item.label}</span>
              <kbd>{item.shortcut}</kbd>
            </button>
          ))}
          <span className="wf-tool-rail__divider" />
          <button
            type="button"
            className="wf-tool-button"
            onClick={unionSelection}
            onFocus={() => {
              if (!unionReadiness.allowed) setNotice(unionReadiness.reason);
            }}
            aria-disabled={!unionReadiness.allowed}
            aria-describedby="wf-union-readiness"
            aria-label="Union selected blocks"
          >
            <span className="wf-tool-button__symbol wf-tool-button__symbol--union" aria-hidden="true">▦</span>
            <span className="wf-tool-button__label">Union</span>
          </button>
          <span className="wf-sr-only" id="wf-union-readiness">
            {unionReadiness.reason}
          </span>
        </div>
        <div className="wf-tool-hint" aria-live="polite">
          <span aria-hidden="true">
            {TOOL_META.find((item) => item.id === tool)?.symbol}
          </span>
          {TOOL_INSTRUCTIONS[tool]}
        </div>

        <div className="wf-canvas-viewport">
          <button
            ref={leftToggleRef}
            type="button"
            className="wf-panel-toggle wf-panel-toggle--left"
            onClick={() => (leftOpen ? closeDrawer("left", false) : openDrawer("left"))}
            aria-label={leftOpen ? "Hide screens panel" : "Show screens panel"}
            aria-expanded={leftOpen}
            aria-controls="wf-screens-panel"
          >
            {leftOpen ? "‹" : "›"}
          </button>
          <button
            ref={rightToggleRef}
            type="button"
            className="wf-panel-toggle wf-panel-toggle--right"
            onClick={() => (rightOpen ? closeDrawer("right", false) : openDrawer("right"))}
            aria-label={rightOpen ? "Hide inspector" : "Show inspector"}
            aria-expanded={rightOpen}
            aria-controls="wf-inspector-panel"
          >
            {rightOpen ? "›" : "‹"}
          </button>

          <div className="wf-canvas-scroll" ref={canvasScrollRef}>
            <div className="wf-canvas-stage">
              <div className="wf-canvas-ruler wf-canvas-ruler--top" aria-hidden="true">
                {Array.from({ length: activeScreen.grid.columns }).map((_, index) => (
                  <span key={index}>{index + 1}</span>
                ))}
              </div>
              <div className="wf-canvas-ruler wf-canvas-ruler--side" aria-hidden="true">
                {Array.from({ length: activeScreen.grid.rows }).map((_, index) => (
                  <span key={index}>{index + 1}</span>
                ))}
              </div>
              <div className="wf-canvas-scale-box" style={scaleBoxStyle}>
                <div
                  ref={canvasRef}
                  className={[
                  "wf-canvas",
                  activeScreen.grid.visible ? "wf-canvas--grid-visible" : "wf-canvas--grid-hidden",
                  interaction ? "wf-canvas--interacting" : "",
                  `wf-canvas--tool-${tool}`,
                ].join(" ")}
                  style={canvasStyle}
                  onPointerDown={onCanvasPointerDown}
                  onPointerMove={onCanvasPointerMove}
                  onKeyDown={onCanvasKeyDown}
                  onFocus={() => setCanvasFocused(true)}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) {
                      setCanvasFocused(false);
                    }
                  }}
                  data-testid="wireframe-canvas"
                  role="application"
                  tabIndex={0}
                  aria-describedby="wf-canvas-instructions"
                  aria-label={`${activeScreen.name} grid canvas, ${activeScreen.grid.columns} columns by ${activeScreen.grid.rows} rows`}
                >
                <span className="wf-sr-only" id="wf-canvas-instructions">
                  Choose a drawing tool, move the keyboard cursor with arrow keys,
                  then press Enter or Space to place an element. With a resizable object
                  selected, use Shift plus an arrow key to resize it by one cell.
                </span>
                <span className="wf-sr-only" id="wf-selected-object-instructions">
                  Use arrow keys to move this object by one cell.
                </span>
                <span className="wf-sr-only" id="wf-selected-resizable-instructions">
                  Use Shift plus an arrow key to resize this object by one cell. Resize
                  handles are available for pointer use.
                </span>
                {activeScreen.grid.visible && (
                  <div className="wf-grid-visual" aria-hidden="true">
                    {Array.from({
                      length: activeScreen.grid.columns * activeScreen.grid.rows,
                    }).map((_, index) => (
                      <i key={index} />
                    ))}
                  </div>
                )}

                {penDraft && (
                  <div
                    className="wf-pen-draft"
                    style={{
                      left: `${gridMetrics.offsetX}px`,
                      top: `${gridMetrics.offsetY}px`,
                      width: `${gridMetrics.gridWidth}px`,
                      height: `${gridMetrics.gridHeight}px`,
                    }}
                    aria-live="polite"
                  >
                    <svg
                      viewBox={`0 0 ${activeScreen.grid.columns} ${activeScreen.grid.rows}`}
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <polyline
                        points={(penDraft.hover
                          ? extendOrthogonalPath(
                              penDraft.vertices,
                              penDraft.hover,
                            )
                          : penDraft.vertices
                        )
                          .map((point) => `${point.x},${point.y}`)
                          .join(" ")}
                      />
                    </svg>
                    {penDraft.vertices.map((point, pointIndex) => (
                      <span
                        key={`${pointIndex}-${point.x}-${point.y}`}
                        className={[
                          "wf-pen-draft__point",
                          pointIndex === 0 ? "wf-pen-draft__point--origin" : "",
                          pointIndex === 0 && penDraft.vertices.length >= 3
                            ? "wf-pen-draft__point--closable"
                            : "",
                        ].join(" ")}
                        style={{
                            left: `${(point.x / activeScreen.grid.columns) * 100}%`,
                            top: `${(point.y / activeScreen.grid.rows) * 100}%`,
                        }}
                        aria-hidden="true"
                      />
                    ))}
                    <span className="wf-sr-only">
                      {penDraft.vertices.length} pen points. Click the first point to close.
                    </span>
                  </div>
                )}

                {interaction?.mode === "draw" &&
                  interaction.tool === "arrow" && (
                    <div
                      className="wf-arrow-draft"
                      style={{
                        left: `${gridMetrics.offsetX}px`,
                        top: `${gridMetrics.offsetY}px`,
                        width: `${gridMetrics.gridWidth}px`,
                        height: `${gridMetrics.gridHeight}px`,
                      }}
                      aria-hidden="true"
                    >
                      <svg
                        viewBox={`0 0 ${activeScreen.grid.columns} ${activeScreen.grid.rows}`}
                        preserveAspectRatio="none"
                      >
                        <defs>
                          <marker
                            id="arrow-draft-head"
                            viewBox="0 0 10 10"
                            refX="8"
                            refY="5"
                            markerWidth="6"
                            markerHeight="6"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 0 L 10 5 L 0 10 z" />
                          </marker>
                        </defs>
                        <path
                          d={roundedOrthogonalPath(
                            arrowRouteBetweenCells(
                              interaction.start,
                              interaction.current,
                            ).map((point) => ({
                              x: point.x + 0.5,
                              y: point.y + 0.5,
                            })),
                          )}
                          markerEnd="url(#arrow-draft-head)"
                        />
                      </svg>
                    </div>
                  )}

                {canvasFocused && tool !== "select" && (
                  <span
                    className={[
                      "wf-keyboard-cursor",
                      tool === "pen" ? "wf-keyboard-cursor--point" : "",
                    ].join(" ")}
                    style={
                      tool === "pen"
                        ? {
                            left: `${gridMetrics.offsetX + keyboardCursor.x * gridMetrics.cellSize}px`,
                            top: `${gridMetrics.offsetY + keyboardCursor.y * gridMetrics.cellSize}px`,
                          }
                        : {
                            left: `${gridMetrics.offsetX + keyboardCursor.x * gridMetrics.cellSize + effectiveGridGap / 2}px`,
                            top: `${gridMetrics.offsetY + keyboardCursor.y * gridMetrics.cellSize + effectiveGridGap / 2}px`,
                            width: `${gridMetrics.cellSize - effectiveGridGap}px`,
                            height: `${gridMetrics.cellSize - effectiveGridGap}px`,
                          }
                    }
                    aria-hidden="true"
                  />
                )}

                {activeScreen.blocks.map((block, index) => {
                  const isSelected = selectedIds.includes(block.id);
                  const parent = block.parentId
                    ? activeScreen.blocks.find((candidate) => candidate.id === block.parentId)
                    : undefined;
                  const frameStyle =
                    block.tool === "arrow" ||
                    block.kind === "compound" ||
                    block.unionCells?.length
                      ? {
                          left: `${gridMetrics.offsetX + block.x * gridMetrics.cellSize}px`,
                          top: `${gridMetrics.offsetY + block.y * gridMetrics.cellSize}px`,
                          width: `${block.w * gridMetrics.cellSize}px`,
                          height: `${block.h * gridMetrics.cellSize}px`,
                        }
                      : insetRectStyle(
                          {
                            x: block.x,
                            y: block.y,
                            width: block.w,
                            height: block.h,
                          },
                          gridMetrics,
                          effectiveGridGap,
                        );
                  const style = {
                    ...frameStyle,
                    "--block-color": block.color,
                    "--block-ink": contrastSafeInk(block.color),
                    "--block-opacity": `${block.opacity / 100}`,
                    "--block-border": block.borderColor,
                    "--block-border-width": `${block.borderWidth}px`,
                    "--arrow-stroke-width": `${clamp(block.borderWidth, 1, 8)}px`,
                    "--block-radius": `${block.radius}px`,
                    zIndex: paintOrder.get(block.id) ?? index + 1,
                    ...(block.tool === "text"
                      ? {
                          ...textAnchorStyle(block.textAnchor),
                          textAlign: block.textAlign ?? "center",
                          fontWeight: block.textWeight === "bold" ? 700 : 500,
                        }
                      : {}),
                  } as CSSProperties;
                  return (
                    <div
                      key={block.id}
                      className={[
                        "wf-block",
                        `wf-block--${block.tool}`,
                        `wf-block--kind-${block.kind}`,
                        isSelected ? "wf-block--selected" : "",
                        parent ? "wf-block--nested" : "",
                      ].join(" ")}
                      style={style}
                      onPointerDown={(event) => onBlockPointerDown(event, block)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          setSelectedIds(
                            event.shiftKey
                              ? selectedIds.includes(block.id)
                                ? selectedIds.filter((id) => id !== block.id)
                                : [...selectedIds, block.id]
                              : [block.id],
                          );
                          chooseTool("select");
                        }
                      }}
                      data-testid={`block-${block.id}`}
                      data-parent-id={block.parentId}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-describedby={
                        isSelected
                          ? isResizableBlock(block)
                            ? "wf-selected-object-instructions wf-selected-resizable-instructions"
                            : "wf-selected-object-instructions"
                          : undefined
                      }
                      aria-keyshortcuts={
                        isSelected
                          ? isResizableBlock(block)
                            ? "ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
                            : "ArrowLeft ArrowRight ArrowUp ArrowDown"
                          : undefined
                      }
                      aria-label={`${block.tool} ${block.kind}, ${blockLabel(block)}, column ${block.x + 1}, row ${block.y + 1}, ${block.w} by ${block.h} cells${parent ? `, nested inside ${blockLabel(parent)}` : ", top level"}`}
                    >
                      {(block.kind === "compound" || block.tool === "pen") &&
                      block.unionCells ? (
                        <div className="wf-union-shape" aria-hidden="true">
                          {block.unionCells.map((cell) => {
                            const occupied = new Set(
                              block.unionCells?.map((item) => `${item.x}:${item.y}`),
                            );
                            const exposedTop = !occupied.has(`${cell.x}:${cell.y - 1}`);
                            const exposedRight = !occupied.has(`${cell.x + 1}:${cell.y}`);
                            const exposedBottom = !occupied.has(`${cell.x}:${cell.y + 1}`);
                            const exposedLeft = !occupied.has(`${cell.x - 1}:${cell.y}`);
                            const inset = effectiveGridGap / 2;
                            const insetTop = exposedTop ? inset : 0;
                            const insetRight = exposedRight ? inset : 0;
                            const insetBottom = exposedBottom ? inset : 0;
                            const insetLeft = exposedLeft ? inset : 0;
                            return (
                              <i
                                key={`${cell.x}:${cell.y}`}
                                style={
                                  {
                                    left: `calc(${(cell.x / block.w) * 100}% + ${insetLeft}px)`,
                                    top: `calc(${(cell.y / block.h) * 100}% + ${insetTop}px)`,
                                    width: `calc(${100 / block.w}% - ${insetLeft + insetRight}px)`,
                                    height: `calc(${100 / block.h}% - ${insetTop + insetBottom}px)`,
                                    borderTopWidth: exposedTop ? block.borderWidth : 0,
                                    borderRightWidth: exposedRight ? block.borderWidth : 0,
                                    borderBottomWidth: exposedBottom ? block.borderWidth : 0,
                                    borderLeftWidth: exposedLeft ? block.borderWidth : 0,
                                    borderTopLeftRadius:
                                      exposedTop && exposedLeft
                                        ? block.radius
                                        : 0,
                                    borderTopRightRadius:
                                      exposedTop && exposedRight
                                        ? block.radius
                                        : 0,
                                    borderBottomRightRadius:
                                      exposedBottom && exposedRight
                                        ? block.radius
                                        : 0,
                                    borderBottomLeftRadius:
                                      exposedBottom && exposedLeft
                                        ? block.radius
                                        : 0,
                                  } as CSSProperties
                                }
                              />
                            );
                          })}
                        </div>
                      ) : null}

                      {isSelected &&
                        selectedIds.length === 1 &&
                        (block.kind === "compound" || block.tool === "pen") &&
                        block.unionCells?.length
                        ? deriveUnionBoundaryRuns(block.unionCells).map((run) => (
                            <button
                              type="button"
                              key={run.id}
                              className={[
                                "wf-segment-handle",
                                `wf-segment-handle--${run.axis}`,
                                `wf-segment-handle--${run.side}`,
                              ].join(" ")}
                              style={
                                run.axis === "horizontal"
                                  ? {
                                      left: `${(((run.start + run.end) / 2) / block.w) * 100}%`,
                                      top: `${(run.line / block.h) * 100}%`,
                                      width: `${((run.end - run.start) / block.w) * 100}%`,
                                    }
                                  : {
                                      left: `${(run.line / block.w) * 100}%`,
                                      top: `${(((run.start + run.end) / 2) / block.h) * 100}%`,
                                      height: `${((run.end - run.start) / block.h) * 100}%`,
                                    }
                              }
                              onPointerDown={(event) =>
                                onUnionEdgePointerDown(event, block, run)
                              }
                              onKeyDown={(event) => {
                                const outwardKey = {
                                  n: "ArrowUp",
                                  e: "ArrowRight",
                                  s: "ArrowDown",
                                  w: "ArrowLeft",
                                }[run.side];
                                const inwardKey = {
                                  n: "ArrowDown",
                                  e: "ArrowLeft",
                                  s: "ArrowUp",
                                  w: "ArrowRight",
                                }[run.side];
                                if (event.key.startsWith("Arrow")) {
                                  event.preventDefault();
                                  event.stopPropagation();
                                }
                                if (
                                  event.key !== outwardKey &&
                                  event.key !== inwardKey
                                ) {
                                  return;
                                }
                                resizeUnionFromKeyboard(
                                  block,
                                  run,
                                  event.key === outwardKey ? 1 : -1,
                                );
                              }}
                              aria-label={`Resize ${
                                { n: "top", e: "right", s: "bottom", w: "left" }[
                                  run.side
                                ]
                              } ${block.tool === "pen" ? "custom block" : "union"} edge, ${
                                run.axis === "horizontal" ? "columns" : "rows"
                              } ${run.start + 1} through ${run.end}`}
                              title="Drag, or use perpendicular arrow keys"
                            />
                          ))
                        : null}

                      {block.tool === "arrow" ? (
                        <div className="wf-arrow-content">
                          {(() => {
                            const route = block.points ?? [
                              { x: 0, y: 0 },
                              { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
                            ];
                            const displayRoute = arrowDisplayHalfRoute(route);
                            const svgPositions = displayRoute.map((point) => ({
                              x: point.x2 / 2,
                              y: point.y2 / 2,
                            }));
                            const positions = svgPositions.map((point) => ({
                              x: (point.x / block.w) * 100,
                              y: (point.y / block.h) * 100,
                            }));
                            const routePath = roundedOrthogonalPath(svgPositions);
                            return (
                              <>
                                <svg
                                  viewBox={`0 0 ${block.w} ${block.h}`}
                                  preserveAspectRatio="none"
                                  aria-hidden="true"
                                >
                                  <defs>
                                    <marker
                                      id={`arrowhead-${block.id}`}
                                      viewBox="0 0 10 10"
                                      refX="8"
                                      refY="5"
                                      markerWidth="6"
                                      markerHeight="6"
                                      orient="auto-start-reverse"
                                    >
                                      <path d="M 0 0 L 10 5 L 0 10 z" />
                                    </marker>
                                  </defs>
                                  <path
                                    className="wf-arrow-content__hit"
                                    d={routePath}
                                  />
                                  <path
                                    className="wf-arrow-content__path"
                                    d={routePath}
                                    markerEnd={`url(#arrowhead-${block.id})`}
                                  />
                                </svg>
                                {block.label ? (
                                  <span className="wf-arrow-content__label">
                                    {block.label}
                                  </span>
                                ) : null}
                                {isSelected && selectedIds.length === 1 ? (
                                  <>
                                    {positions.map((position, pointIndex) =>
                                      pointIndex === 0 ||
                                      pointIndex === positions.length - 1 ? (
                                        <button
                                          type="button"
                                          key={`endpoint-${pointIndex}`}
                                          className="wf-arrow-endpoint-handle"
                                          style={{
                                            left: `${position.x}%`,
                                            top: `${position.y}%`,
                                          }}
                                          onPointerDown={(event) =>
                                            beginArrowInteraction(event, block, {
                                              mode: "arrow-endpoint",
                                              endpoint:
                                                pointIndex === 0 ? "start" : "end",
                                            })
                                          }
                                          onKeyDown={(event) => {
                                            const movement = {
                                              ArrowLeft: { dx: -1, dy: 0 },
                                              ArrowRight: { dx: 1, dy: 0 },
                                              ArrowUp: { dx: 0, dy: -1 },
                                              ArrowDown: { dx: 0, dy: 1 },
                                            }[event.key];
                                            if (!movement) return;
                                            event.preventDefault();
                                            event.stopPropagation();
                                            editArrowFromKeyboard(block, {
                                              mode: "endpoint",
                                              endpoint:
                                                pointIndex === 0 ? "start" : "end",
                                              ...movement,
                                            });
                                          }}
                                          aria-label={`Move ${pointIndex === 0 ? "start" : "end"} arrow endpoint`}
                                        />
                                      ) : null,
                                    )}
                                    {positions.slice(0, -1).map((position, segmentIndex) => {
                                      const next = positions[segmentIndex + 1];
                                      const horizontal =
                                        Math.abs(next.x - position.x) >=
                                        Math.abs(next.y - position.y);
                                      return (
                                        <button
                                          type="button"
                                          key={`segment-${segmentIndex}`}
                                          className={[
                                            "wf-segment-handle",
                                            "wf-arrow-segment-handle",
                                            `wf-segment-handle--${horizontal ? "horizontal" : "vertical"}`,
                                          ].join(" ")}
                                          style={
                                            horizontal
                                              ? {
                                                  left: `${(position.x + next.x) / 2}%`,
                                                  top: `${(position.y + next.y) / 2}%`,
                                                  width: `${Math.abs(next.x - position.x)}%`,
                                                }
                                              : {
                                                  left: `${(position.x + next.x) / 2}%`,
                                                  top: `${(position.y + next.y) / 2}%`,
                                                  height: `${Math.abs(next.y - position.y)}%`,
                                                }
                                          }
                                          onPointerDown={(event) =>
                                            beginArrowInteraction(
                                              event,
                                              block,
                                              {
                                                mode: "arrow-segment",
                                                segmentIndex,
                                              },
                                            )
                                          }
                                          onKeyDown={(event) => {
                                            const delta = horizontal
                                              ? event.key === "ArrowUp"
                                                ? -1
                                                : event.key === "ArrowDown"
                                                  ? 1
                                                  : 0
                                              : event.key === "ArrowLeft"
                                                ? -1
                                                : event.key === "ArrowRight"
                                                  ? 1
                                                  : 0;
                                            if (event.key.startsWith("Arrow")) {
                                              event.preventDefault();
                                              event.stopPropagation();
                                            }
                                            if (!delta) return;
                                            editArrowFromKeyboard(
                                              block,
                                              {
                                                mode: "segment",
                                                segmentIndex,
                                                delta,
                                              },
                                            );
                                          }}
                                          aria-label={`Reroute ${
                                            horizontal ? "horizontal" : "vertical"
                                          } arrow segment ${segmentIndex + 1}, from cell ${
                                            route[segmentIndex].x + 1
                                          },${route[segmentIndex].y + 1} to cell ${
                                            route[segmentIndex + 1].x + 1
                                          },${route[segmentIndex + 1].y + 1}`}
                                        />
                                      );
                                    })}
                                  </>
                                ) : null}
                              </>
                            );
                          })()}
                        </div>
                      ) : block.tool === "pen" && !block.unionCells?.length ? (
                        <div className="wf-pen-content" aria-label={block.label || "Pen path"}>
                          {(() => {
                            const polygon = (block.points ?? [])
                              .map((point) => {
                                const position = penPointPosition(block, point);
                                return `${position.x},${position.y}`;
                              })
                              .join(" ");
                            return (
                              <>
                                <svg
                                  viewBox="0 0 100 100"
                                  preserveAspectRatio="none"
                                  aria-hidden="true"
                                >
                                  <defs>
                                    <clipPath id={`pen-clip-${block.id}`}>
                                      <polygon points={polygon} />
                                    </clipPath>
                                  </defs>
                                  <polygon
                                    className="wf-pen-content__polygon"
                                    points={polygon}
                                    clipPath={`url(#pen-clip-${block.id})`}
                                  />
                                </svg>
                                {isSelected
                                  ? block.points?.map((point, pointIndex) => {
                                      const position = penPointPosition(block, point);
                                      return (
                                        <span
                                          key={`vertex-${pointIndex}`}
                                          className="wf-pen-vertex"
                                          style={{
                                            left: `${position.x}%`,
                                            top: `${position.y}%`,
                                          }}
                                          aria-hidden="true"
                                        />
                                      );
                                    })
                                  : null}
                              </>
                            );
                          })()}
                        </div>
                      ) : block.tool === "block" &&
                        block.kind !== "compound" ? (
                        <SemanticBlockPreview block={block} />
                      ) : (
                        <>
                          {(block.label || block.tool === "text") &&
                            block.kind !== "compound" && (
                            <span
                              className="wf-block__label"
                              style={{
                                whiteSpace:
                                  block.tool === "text" && block.textWrap ? "normal" : "nowrap",
                              }}
                            >
                              {blockLabel(block)}
                            </span>
                          )}
                        </>
                      )}

                      {parent && (
                        <span className="wf-block__nest-mark" title={`Inside ${blockLabel(parent)}`}>
                          ↳
                        </span>
                      )}

                    </div>
                  );
                })}

                {selectedBlocks
                    .filter(
                      (block) =>
                        isResizableBlock(block) &&
                        block.kind !== "compound" &&
                        block.tool !== "arrow" &&
                        !block.unionCells?.length,
                    )
                    .map((block) => (
                      <div
                        className="wf-selection-overlay"
                        key={`selection-${block.id}`}
                        style={insetRectStyle(
                          {
                            x: block.x,
                            y: block.y,
                            width: block.w,
                            height: block.h,
                          },
                          gridMetrics,
                          effectiveGridGap,
                        )}
                      >
                        {selectedIds.length === 1 && (
                          <>
                          <span className="wf-block__measure wf-block__measure--top">
                            {block.w}c
                          </span>
                          <span className="wf-block__measure wf-block__measure--side">
                            {block.h}r
                          </span>
                          {HANDLES.map((handle) => (
                          <span
                            key={handle}
                            className={`wf-resize-handle wf-resize-handle--${handle}`}
                            onPointerDown={(event) =>
                              onResizePointerDown(event, block, handle)
                            }
                            aria-hidden="true"
                            data-testid={`resize-${handle}`}
                          />
                          ))}
                          </>
                        )}
                      </div>
                    ))}

                {previewRect && interaction?.mode === "marquee" ? (
                  <div
                    className="wf-marquee-preview"
                    style={insetRectStyle(
                      {
                        x: previewRect.x,
                        y: previewRect.y,
                        width: previewRect.w,
                        height: previewRect.h,
                      },
                      gridMetrics,
                      effectiveGridGap,
                    )}
                    aria-hidden="true"
                  />
                ) : previewRect ? (
                  <div
                    className={`wf-draw-preview wf-draw-preview--${interaction?.mode === "draw" ? interaction.tool : "block"}`}
                    style={insetRectStyle(
                      {
                        x: previewRect.x,
                        y: previewRect.y,
                        width: previewRect.w,
                        height: previewRect.h,
                      },
                      gridMetrics,
                      effectiveGridGap,
                    )}
                    aria-hidden="true"
                  >
                    <span>{previewRect.w} × {previewRect.h}</span>
                  </div>
                ) : null}
                </div>
              </div>
            </div>
          </div>

          {!activeScreen.blocks.length && !interaction && (
            <div className="wf-empty-canvas-overlay">
              <div className="wf-empty-canvas">
                <span className="wf-empty-canvas__gesture" aria-hidden="true">↘</span>
                <strong>Draw your first block</strong>
                <span>Choose Block, then drag across the grid.</span>
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    chooseTool("block");
                    window.requestAnimationFrame(() => canvasRef.current?.focus());
                  }}
                >
                  Choose Block tool
                </button>
              </div>
            </div>
          )}

          <div className="wf-canvas-controls">
            <button
              type="button"
              disabled={zoom <= 0.25}
              onClick={() => setZoom((value) => clamp(value - 0.1, 0.25, 1.5))}
              aria-label="Zoom out"
            >
              −
            </button>
            <output aria-label="Current zoom">{Math.round(zoom * 100)}%</output>
            <button
              type="button"
              disabled={zoom >= 1.5}
              onClick={() => setZoom((value) => clamp(value + 0.1, 0.25, 1.5))}
              aria-label="Zoom in"
            >
              ＋
            </button>
            <span />
            <button type="button" onClick={() => fitCanvas(true)}>Fit</button>
          </div>

          <div className="wf-statusbar" role="status">
            <span>{notice}</span>
            <span>{activeScreen.grid.columns} × {activeScreen.grid.rows} grid</span>
            <span>{activeScreen.blocks.length} element{activeScreen.blocks.length === 1 ? "" : "s"}</span>
          </div>

          {pendingDelete && (
            <div
              className="wf-delete-choice"
              role="region"
              aria-labelledby="wf-delete-choice-title"
              aria-describedby="wf-delete-choice-description"
            >
              <div>
                <strong id="wf-delete-choice-title">This block contains elements</strong>
                <span id="wf-delete-choice-description">
                  Keep the {pendingDelete.descendantIds.length} nested element
                  {pendingDelete.descendantIds.length === 1 ? "" : "s"}, or delete
                  everything inside?
                </span>
              </div>
              <div className="wf-delete-choice__actions">
                <button
                  ref={deleteChoiceRef}
                  type="button"
                  onClick={() => finishPendingDelete("keep")}
                >
                  Keep children
                </button>
                <button
                  type="button"
                  className="wf-danger-button"
                  onClick={() => finishPendingDelete("all")}
                >
                  Delete all
                </button>
                <button type="button" onClick={() => finishPendingDelete("cancel")}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <aside
        className="wf-sidebar wf-sidebar--inspector"
        id="wf-inspector-panel"
        aria-label="Inspector"
        aria-hidden={!rightOpen}
        inert={!rightOpen ? true : undefined}
      >
        <div className="wf-panel-heading">
          <span>Inspector</span>
          <span className="wf-panel-heading__actions">
            <span className="wf-panel-heading__meta">
              {selectedIds.length > 1
                ? `${selectedIds.length} selected`
                : primaryBlock
                  ? blockLabel(primaryBlock)
                  : "Properties"}
            </span>
            <button
              ref={rightCloseRef}
              type="button"
              className="wf-icon-button wf-icon-button--small wf-drawer-close"
              onClick={() => closeDrawer("right")}
              aria-label="Close inspector"
            >
              ×
            </button>
          </span>
        </div>
        <div className="wf-inspector-tabs" role="group" aria-label="Inspector view">
          <button
            type="button"
            aria-pressed={inspectorMode === "canvas"}
            onClick={() =>
              setInspectorChoice({ mode: "canvas", selectionKey })
            }
          >
            Screen
          </button>
          <button
            type="button"
            aria-pressed={inspectorMode === "selection"}
            disabled={!primaryBlock}
            onClick={() =>
              setInspectorChoice({ mode: "selection", selectionKey })
            }
          >
            Selection{selectedIds.length ? ` · ${selectedIds.length}` : ""}
          </button>
        </div>

        {inspectorMode === "selection" && primaryBlock ? (
          selectedIds.length > 1 ? (
          <div className="wf-inspector" data-testid="multi-selection-inspector">
            <section className="wf-inspector-section wf-selection-summary">
              <span className="wf-selection-summary__mark" aria-hidden="true">▦</span>
              <div>
                <h2>Multiple selection</h2>
                <strong>{selectedIds.length} elements selected</strong>
                <p>
                  Move, duplicate, reorder, or combine the selection as one group.
                </p>
              </div>
            </section>
            <section className="wf-inspector-section">
              <h2>Combine</h2>
              <div className="wf-structure-note">
                <span>
                  {unionReadiness.allowed ? "Ready to combine" : "Union unavailable"}
                </span>
                <small>{unionReadiness.reason}</small>
              </div>
              <button
                type="button"
                className="wf-wide-action"
                onClick={unionSelection}
                disabled={!unionReadiness.allowed}
              >
                Union selected blocks
              </button>
            </section>
            <section className="wf-inspector-section">
              <h2>Actions</h2>
              <div className="wf-inspector-actions">
                <button type="button" onClick={() => reorderSelected("back")}>
                  Send back
                </button>
                <button type="button" onClick={() => reorderSelected("front")}>
                  Bring front
                </button>
                <button type="button" onClick={duplicateSelected}>Duplicate</button>
                <button type="button" onClick={deleteSelected} className="wf-danger-button">
                  Delete
                </button>
              </div>
            </section>
          </div>
          ) : (
          <div className="wf-inspector" data-testid="block-inspector">
            <section className="wf-inspector-section">
              <h2>Identity</h2>
              <label className="wf-field">
                <span>
                  {primaryBlock.tool === "arrow"
                    ? "Label (optional)"
                    : primaryBlock.tool === "block" &&
                        primaryBlock.kind !== "compound" &&
                        primaryBlock.kind !== "plain"
                      ? "Content / accessible name"
                      : "Label"}
                </span>
                <input
                  ref={labelInputRef}
                  type="text"
                  value={primaryBlock.label}
                  placeholder={
                    primaryBlock.tool === "text"
                      ? "Type text…"
                      : primaryBlock.tool === "arrow"
                        ? "Optional label"
                        : "Name this element"
                  }
                  onFocus={beginInspectorEdit}
                  onBlur={(event) => {
                    if (suppressLabelBlurRef.current) {
                      suppressLabelBlurRef.current = false;
                      inspectorEditStartRef.current = null;
                      return;
                    }
                    if (
                      primaryBlock.tool === "text" &&
                      event.currentTarget.value.trim() === ""
                    ) {
                      const editStart = inspectorEditStartRef.current;
                      inspectorEditStartRef.current = null;
                      if (pendingTextEditId === primaryBlock.id) {
                        setProject((current) => {
                          const next = {
                            ...current,
                            screens: current.screens.map((screen) =>
                              screen.id === current.activeScreenId
                                ? {
                                    ...screen,
                                    blocks: screen.blocks.filter(
                                      (block) => block.id !== primaryBlock.id,
                                    ),
                                  }
                                : screen,
                            ),
                          };
                          projectRef.current = next;
                          return next;
                        });
                        historyRef.current.pop();
                        syncHistoryAvailability();
                        setNotice("Empty text removed");
                      } else {
                        setProject((current) => {
                          const next = {
                            ...current,
                            screens: current.screens.map((screen) =>
                              screen.id === current.activeScreenId
                                ? {
                                    ...screen,
                                    blocks: screen.blocks.filter(
                                      (block) => block.id !== primaryBlock.id,
                                    ),
                                  }
                                : screen,
                            ),
                          };
                          projectRef.current = next;
                          return next;
                        });
                        if (editStart) {
                          historyRef.current.push(editStart);
                          if (historyRef.current.length > 80) {
                            historyRef.current.shift();
                          }
                        }
                        futureRef.current = [];
                        setHistoryAvailability({
                          canUndo: historyRef.current.length > 0,
                          canRedo: false,
                        });
                        setSaveStatus("saving");
                        setNotice("Empty text removed");
                      }
                      setPendingTextEditId(null);
                      setSelectedIds([]);
                      return;
                    }
                    if (pendingTextEditId === primaryBlock.id) {
                      inspectorEditStartRef.current = null;
                      setPendingTextEditId(null);
                      setSaveStatus("saving");
                      setNotice("Text added");
                      return;
                    }
                    finishInspectorEdit("Label updated");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      const editStart = inspectorEditStartRef.current;
                      suppressLabelBlurRef.current = true;
                      inspectorEditStartRef.current = null;
                      if (
                        primaryBlock.tool === "text" &&
                        pendingTextEditId === primaryBlock.id
                      ) {
                        setProject((current) => {
                          const next = {
                            ...current,
                            screens: current.screens.map((screen) =>
                              screen.id === current.activeScreenId
                                ? {
                                    ...screen,
                                    blocks: screen.blocks.filter(
                                      (block) => block.id !== primaryBlock.id,
                                    ),
                                  }
                                : screen,
                            ),
                          };
                          projectRef.current = next;
                          return next;
                        });
                        historyRef.current.pop();
                        syncHistoryAvailability();
                        setPendingTextEditId(null);
                        setSelectedIds([]);
                        setNotice("Text cancelled");
                      } else {
                        if (editStart) {
                          projectRef.current = editStart;
                          setProject(editStart);
                        }
                        setNotice("Edit cancelled");
                      }
                      event.currentTarget.blur();
                    } else if (
                      event.key === "Enter" &&
                      (event.metaKey || event.ctrlKey)
                    ) {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                  onChange={(event) =>
                    updateSelectedBlocks(
                      { label: event.target.value },
                      "Label updated",
                      false,
                    )
                  }
                />
              </label>
              {primaryBlock.tool === "text" && (
                <>
                  {compact && (
                    <button
                      type="button"
                      className="wf-wide-action wf-return-to-canvas"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={finishTextAndReturnToCanvas}
                    >
                      Done and return to canvas
                    </button>
                  )}
                  <label className="wf-field">
                    <span>Anchor</span>
                    <select
                      value={primaryBlock.textAnchor ?? "center"}
                      onChange={(event) =>
                        updateSelectedBlocks(
                          { textAnchor: event.target.value as TextAnchor },
                          "Text anchor updated",
                        )
                      }
                    >
                      {TEXT_ANCHORS.map((anchor) => (
                        <option value={anchor} key={anchor}>
                          {anchor
                            .split("-")
                            .map((part) => part[0].toUpperCase() + part.slice(1))
                            .join(" ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="wf-inspector-actions" aria-label="Text formatting">
                    {(["left", "center", "right"] as const).map((alignment) => (
                      <button
                        type="button"
                        key={alignment}
                        aria-label={`Align text ${alignment}`}
                        aria-pressed={(primaryBlock.textAlign ?? "center") === alignment}
                        onClick={() =>
                          updateSelectedBlocks(
                            { textAlign: alignment },
                            `Text aligned ${alignment}`,
                          )
                        }
                      >
                        {alignment === "left" ? "≡←" : alignment === "right" ? "→≡" : "≡"}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-pressed={primaryBlock.textWeight === "bold"}
                      onClick={() =>
                        updateSelectedBlocks(
                          {
                            textWeight:
                              primaryBlock.textWeight === "bold" ? "regular" : "bold",
                          },
                          "Text emphasis updated",
                        )
                      }
                    >
                      Bold
                    </button>
                    <button
                      type="button"
                      aria-pressed={primaryBlock.textWrap !== false}
                      onClick={() =>
                        updateSelectedBlocks(
                          { textWrap: primaryBlock.textWrap === false },
                          "Text wrapping updated",
                        )
                      }
                    >
                      Wrap
                    </button>
                  </div>
                </>
              )}
              {primaryBlock.tool === "block" &&
                primaryBlock.kind !== "compound" && (
              <label className="wf-field">
                <span>Element</span>
                <select
                  value={primaryBlock.kind}
                  onChange={(event) =>
                    updateSelectedBlockKind(event.target.value as BlockKind)
                  }
                >
                  <option value="plain">Block (default)</option>
                  {BLOCK_ELEMENT_GROUPS.map((group) => (
                    <optgroup label={group.label} key={group.label}>
                      {group.options.map((option) => (
                        <option value={option.kind} key={option.kind}>
                          {option.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <small>
                  Choose a native element only when its behavior matters.
                </small>
              </label>
              )}
            </section>

            {primaryBlock.tool !== "arrow" &&
            !primaryBlock.unionCells?.length && (
            <section className="wf-inspector-section">
              <h2>Position</h2>
              <div className="wf-field-grid wf-field-grid--four">
                {(["x", "y", "w", "h"] as const).map((key) => {
                  const range = primaryGeometryRanges?.[key] ?? {
                    minimum: 1,
                    maximum:
                      key === "x" || key === "w"
                        ? activeScreen.grid.columns
                        : activeScreen.grid.rows,
                  };
                  return (
                    <NumericDraftField
                      key={`${primaryBlock.id}-${key}`}
                      id={`wf-geometry-${primaryBlock.id}-${key}`}
                      label={key.toUpperCase()}
                      accessibleLabel={
                        key === "x"
                          ? "X position, one-based column"
                          : key === "y"
                            ? "Y position, one-based row"
                            : key === "w"
                              ? "Width"
                              : "Height"
                      }
                      value={
                        key === "x" || key === "y"
                          ? primaryBlock[key] + 1
                          : primaryBlock[key]
                      }
                      minimum={range.minimum}
                      maximum={range.maximum}
                      disabled={
                        (key === "w" || key === "h") &&
                        !isResizableBlock(primaryBlock)
                      }
                      onCommit={(value) => updatePrimaryGeometry(key, value)}
                    />
                  );
                })}
              </div>
            </section>
            )}

            <section className="wf-inspector-section">
              <h2>{primaryBlock.tool === "arrow" ? "Connector" : "Appearance"}</h2>
              <div
                className="wf-color-row"
                aria-label={
                  primaryBlock.tool === "arrow" ? "Line color" : "Fill color"
                }
              >
                {COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={primaryBlock.color === color ? "wf-swatch--active" : ""}
                    style={{ backgroundColor: color }}
                    onClick={() =>
                      updateSelectedBlocks(
                        { color },
                        primaryBlock.tool === "arrow"
                          ? "Line color updated"
                          : "Fill updated",
                      )
                    }
                    aria-label={`Set ${primaryBlock.tool === "arrow" ? "line" : "fill"} to ${color}`}
                    aria-pressed={primaryBlock.color === color}
                  />
                ))}
                <label
                  className="wf-color-custom"
                  title={
                    primaryBlock.tool === "arrow"
                      ? "Custom line color"
                      : "Custom fill"
                  }
                >
                  <input
                    type="color"
                    value={primaryBlock.color}
                    onChange={(event) =>
                      updateSelectedBlocks(
                        { color: event.target.value },
                        primaryBlock.tool === "arrow"
                          ? "Line color updated"
                          : "Fill updated",
                      )
                    }
                    aria-label={
                      primaryBlock.tool === "arrow"
                        ? "Custom line color"
                        : "Custom fill color"
                    }
                  />
                  +
                </label>
              </div>
              {primaryBlock.tool === "arrow" ? (
                <NumericDraftField
                  key={`${primaryBlock.id}-arrow-stroke`}
                  id={`wf-arrow-stroke-${primaryBlock.id}`}
                  label="Stroke width"
                  accessibleLabel="Arrow stroke width"
                  value={primaryBlock.borderWidth}
                  minimum={1}
                  maximum={8}
                  onCommit={(value) =>
                    updateSelectedBlocks(
                      { borderWidth: value },
                      "Stroke width updated",
                    )
                  }
                />
              ) : (
              <>
              <label className="wf-range-field">
                <span>Opacity</span>
                <input
                  type="range"
                  min="5"
                  max="100"
                  value={primaryBlock.opacity}
                  onPointerDown={beginInspectorEdit}
                  onPointerUp={() => finishInspectorEdit("Opacity updated")}
                  onFocus={beginInspectorEdit}
                  onBlur={() => finishInspectorEdit("Opacity updated")}
                  onChange={(event) =>
                    updateSelectedBlocks(
                      { opacity: Number(event.target.value) },
                      "Opacity updated",
                      false,
                    )
                  }
                />
                <output>{primaryBlock.opacity}%</output>
              </label>
              <div className="wf-field-grid wf-field-grid--two">
                <label className="wf-field">
                  <span>Border</span>
                  <input
                    type="color"
                    value={primaryBlock.borderColor}
                    onChange={(event) =>
                      updateSelectedBlocks(
                        { borderColor: event.target.value },
                        "Border updated",
                      )
                    }
                  />
                </label>
                <NumericDraftField
                  key={`${primaryBlock.id}-border-width`}
                  id={`wf-border-width-${primaryBlock.id}`}
                  label="Width"
                  accessibleLabel="Block border width"
                  value={primaryBlock.borderWidth}
                  minimum={0}
                  maximum={8}
                  onCommit={(value) =>
                    updateSelectedBlocks(
                      { borderWidth: value },
                      "Border updated",
                    )
                  }
                />
              </div>
              <label className="wf-range-field">
                <span>Corners</span>
                <input
                  type="range"
                  min="0"
                  max="24"
                  value={primaryBlock.radius}
                  onPointerDown={beginInspectorEdit}
                  onPointerUp={() => finishInspectorEdit("Corners updated")}
                  onFocus={beginInspectorEdit}
                  onBlur={() => finishInspectorEdit("Corners updated")}
                  onChange={(event) =>
                    updateSelectedBlocks(
                      { radius: Number(event.target.value) },
                      "Corners updated",
                      false,
                    )
                  }
                />
                <output>{primaryBlock.radius}px</output>
              </label>
              </>
              )}
            </section>

            <section className="wf-inspector-section">
              <h2>Actions</h2>
              {primaryBlock.tool !== "arrow" && (
              <div className="wf-structure-note">
                <span>{primaryBlock.parentId ? "Nested block" : "Top level"}</span>
                <small>
                  {primaryBlock.parentId
                    ? `Inside ${blockLabel(activeScreen.blocks.find((item) => item.id === primaryBlock.parentId) ?? primaryBlock)}`
                    : "Drag inside a larger block to nest"}
                </small>
              </div>
              )}
              <div className="wf-inspector-actions">
                <button type="button" onClick={() => reorderSelected("back")}>
                  Send back
                </button>
                <button type="button" onClick={() => reorderSelected("front")}>
                  Bring front
                </button>
                <button type="button" onClick={duplicateSelected}>Duplicate</button>
                <button type="button" onClick={deleteSelected} className="wf-danger-button">
                  Delete
                </button>
              </div>
            </section>
          </div>
          )
        ) : (
          <div className="wf-inspector" data-testid="canvas-inspector">
            <section className="wf-inspector-section">
              <h2>Screen size</h2>
              <label className="wf-field">
                <span>Preset</span>
                <select
                  value={
                    SCREEN_PRESETS.find(
                      (preset) =>
                        preset.width === activeScreen.grid.width &&
                        preset.height === activeScreen.grid.height,
                    )?.label ?? "Custom"
                  }
                  onChange={(event) => {
                    const preset = SCREEN_PRESETS.find(
                      (item) => item.label === event.target.value,
                    );
                    if (preset) updateGrid(preset);
                  }}
                >
                  {SCREEN_PRESETS.map((preset) => (
                    <option key={preset.label}>{preset.label}</option>
                  ))}
                  <option>Custom</option>
                </select>
              </label>
              <div className="wf-field-grid wf-field-grid--two">
                <NumericDraftField
                  key={`${activeScreen.id}-canvas-width`}
                  id={`wf-canvas-width-${activeScreen.id}`}
                  label="W"
                  accessibleLabel="Canvas width"
                  value={activeScreen.grid.width}
                  minimum={280}
                  maximum={1920}
                  onCommit={(value) => updateGrid({ width: value })}
                />
                <NumericDraftField
                  key={`${activeScreen.id}-canvas-height`}
                  id={`wf-canvas-height-${activeScreen.id}`}
                  label="H"
                  accessibleLabel="Canvas height"
                  value={activeScreen.grid.height}
                  minimum={280}
                  maximum={1800}
                  onCommit={(value) => updateGrid({ height: value })}
                />
              </div>
            </section>

            <section className="wf-inspector-section">
              <h2>Grid</h2>
              <label className="wf-range-field">
                <span>Cell size</span>
                <input
                  type="range"
                  min="24"
                  max="64"
                  step="2"
                  value={activeScreen.grid.cellSize}
                  onPointerDown={beginInspectorEdit}
                  onPointerUp={() => finishInspectorEdit("Cell size updated")}
                  onFocus={beginInspectorEdit}
                  onBlur={() => finishInspectorEdit("Cell size updated")}
                  onChange={(event) =>
                    updateGrid(
                      { cellSize: Number(event.target.value) },
                      false,
                    )
                  }
                />
                <output>{activeScreen.grid.cellSize}px</output>
              </label>
              <div className="wf-structure-note">
                <span>
                  {activeScreen.grid.columns} columns × {activeScreen.grid.rows} rows
                </span>
                <small>The largest complete square-cell grid that fits this canvas</small>
              </div>
              <label className="wf-range-field">
                <span>Cell gap</span>
                <input
                  type="range"
                  min="0"
                  max="12"
                  value={activeScreen.grid.gap}
                  onPointerDown={beginInspectorEdit}
                  onPointerUp={() => finishInspectorEdit("Cell gap updated")}
                  onFocus={beginInspectorEdit}
                  onBlur={() => finishInspectorEdit("Cell gap updated")}
                  onChange={(event) =>
                    updateGrid({ gap: Number(event.target.value) }, false)
                  }
                />
                <output>{activeScreen.grid.gap}px</output>
              </label>
              <label className="wf-switch-field">
                <span>
                  <b>Show grid</b>
                  <small>Keep cells visible behind blocks</small>
                </span>
                <input
                  type="checkbox"
                  checked={activeScreen.grid.visible}
                  onChange={(event) => updateGrid({ visible: event.target.checked })}
                />
              </label>
            </section>

            {activeScreen.blocks.length === 0 && (
              <section className="wf-inspector-section wf-inspector-section--tip">
                <span className="wf-tip-mark" aria-hidden="true">✦</span>
                <div>
                  <h2>Sketch the structure</h2>
                  <p>Map what goes where. Inlay keeps the result aligned and ready to hand to an agent.</p>
                </div>
              </section>
            )}

            <section className="wf-inspector-section wf-handoff-section">
              <div className="wf-section-heading-row">
                <h2>Handoff</h2>
                <span>Optional</span>
              </div>
              <label className="wf-field wf-field--textarea">
                <span>Screen intent</span>
                <textarea
                  value={activeScreen.intent ?? ""}
                  maxLength={SCREEN_INTENT_LIMIT}
                  rows={4}
                  placeholder="What should this screen help someone do?"
                  onFocus={beginInspectorEdit}
                  onBlur={() => finishInspectorEdit("Screen intent updated")}
                  onChange={(event) => {
                    const intent = event.target.value;
                    updateActiveScreen(
                      (screen) => ({ ...screen, intent }),
                      undefined,
                      false,
                    );
                  }}
                />
                <small className="wf-field-support">
                  <span>Included in exported HTML and the agent note.</span>
                  <span>{(activeScreen.intent ?? "").length}/{SCREEN_INTENT_LIMIT}</span>
                </small>
              </label>
              <button
                type="button"
                className="wf-wide-action wf-wide-action--handoff"
                onClick={copyAgentNote}
              >
                Copy agent note
              </button>
              {manualCopyNote && (
                <label className="wf-field wf-manual-copy-field">
                  <span>Copy manually</span>
                  <textarea
                    ref={manualCopyRef}
                    value={manualCopyNote}
                    readOnly
                    rows={7}
                    aria-describedby="wf-manual-copy-guidance"
                  />
                  <small id="wf-manual-copy-guidance">
                    Select the note above, copy it, then attach the exported HTML file.
                  </small>
                </label>
              )}
            </section>
          </div>
        )}

        <button
          type="button"
          className="wf-help-button"
          onClick={() => setHelpOpen((open) => !open)}
          aria-expanded={helpOpen}
          aria-controls="wf-keyboard-help"
        >
          <span aria-hidden="true">?</span> Keyboard guide
        </button>
        {helpOpen && (
          <div className="wf-keyboard-help" id="wf-keyboard-help">
            <div><span>Tools</span><kbd>V B T A P</kbd></div>
            <div><span>Undo / redo</span><kbd>⌘Z / ⇧⌘Z</kbd></div>
            <div><span>Duplicate</span><kbd>⌘D</kbd></div>
            <div><span>Nudge</span><kbd>Arrow keys</kbd></div>
            <div><span>Resize</span><kbd>⇧ + Arrow keys</kbd></div>
            <div><span>Layer order</span><kbd>[ / ]</kbd></div>
            <div><span>Multi-select</span><kbd>⇧ + click</kbd></div>
            <div><span>Pen point / close</span><kbd>Space / Enter</kbd></div>
            <div><span>Cancel / clear</span><kbd>Esc</kbd></div>
          </div>
        )}
      </aside>
    </div>
  );
}

export default WireframeStudio;
