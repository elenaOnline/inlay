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
  | "compound";
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

type GridSettings = {
  columns: number;
  rows: number;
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
};

type StudioScreen = {
  id: string;
  name: string;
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
  forceSibling: boolean;
};

type MoveInteraction = {
  mode: "move";
  start: GridCell;
  original: Record<string, Pick<StudioBlock, "x" | "y" | "w" | "h">>;
  blockIds: string[];
  rootIds: string[];
  forceSibling: boolean;
};

type ResizeInteraction = {
  mode: "resize";
  start: GridCell;
  original: Pick<StudioBlock, "x" | "y" | "w" | "h">;
  blockId: string;
  handle: Handle;
};

type Interaction = DrawInteraction | MoveInteraction | ResizeInteraction;

const STORAGE_KEY = "gridcraft-studio-project-v1";
const DEFAULT_GRID: GridSettings = {
  columns: 12,
  rows: 16,
  gap: 2,
  width: 780,
  height: 920,
  visible: true,
};
const COLORS = ["#2e2c28", "#b26b32", "#526d62", "#65718a", "#9b5d5d", "#d9c6a5"];
const BLOCK_KINDS: BlockKind[] = [
  "plain",
  "container",
  "image",
  "button",
  "input",
  "card",
  "navigation",
  "video",
  "slider",
  "compound",
];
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

const safeFilename = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "wireframe";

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
        !Array.isArray(screen.blocks) ||
        !screen.grid ||
        !isFiniteInteger(screen.grid.columns, 4) ||
        screen.grid.columns > 48 ||
        !isFiniteInteger(screen.grid.rows, 4) ||
        screen.grid.rows > 48 ||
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
                  (cell as GridCell).x < block.w &&
                  (cell as GridCell).y < block.h,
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
          const validToolGeometry = specializedPointsAreValid(
            block.tool,
            block.points,
          );
          return (
            validCells(block.points) &&
            validCells(block.unionCells) &&
            validTextOptions &&
            validArrowOptions &&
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
          point.x !== cells[index - 1].x ||
          point.y !== cells[index - 1].y,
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
): GridCell[] | undefined {
  if (!points || (tool !== "arrow" && tool !== "pen")) return points;
  const clamped = points.map((point) => ({
    x: clamp(point.x, 0, width - 1),
    y: clamp(point.y, 0, height - 1),
  }));
  if (specializedPointsAreValid(tool, clamped)) return clamped;
  if (tool === "arrow") {
    return [
      { x: 0, y: 0 },
      { x: Math.max(1, width - 1), y: 0 },
      { x: Math.max(1, width - 1), y: Math.max(1, height - 1) },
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

function exportBlockMarkup(
  block: StudioBlock,
  screen: StudioScreen,
  childrenByParent: Map<string | undefined, StudioBlock[]>,
  parent?: StudioBlock,
): string {
  const basisColumns = parent?.w ?? screen.grid.columns;
  const basisRows = parent?.h ?? screen.grid.rows;
  const relativeX = block.x - (parent?.x ?? 0);
  const relativeY = block.y - (parent?.y ?? 0);
  const anchorStyle = textAnchorStyle(block.textAnchor);
  const style = [
    `left:${(relativeX / basisColumns) * 100}%`,
    `top:${(relativeY / basisRows) * 100}%`,
    `width:${(block.w / basisColumns) * 100}%`,
    `height:${(block.h / basisRows) * 100}%`,
    `--fill:${safeCssColor(block.color, "#d9c6a5")}`,
    `--ink:${contrastSafeInk(block.color)}`,
    `--stroke:${safeCssColor(block.borderColor, "#2e2c28")}`,
    `--opacity:${clamp(block.opacity, 5, 100) / 100}`,
    `--stroke-width:${clamp(block.borderWidth, 0, 8)}px`,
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
    unionCells ? `data-grid-cells="${escapeHtml(unionCells)}"` : "",
    block.tool === "text"
      ? `data-text-anchor="${escapeHtml(block.textAnchor ?? "center")}"`
      : "",
    block.tool === "arrow"
      ? `data-arrow-start-anchor="${escapeHtml(block.arrowStartAnchor ?? "center")}"`
      : "",
    block.tool === "arrow"
      ? `data-arrow-end-anchor="${escapeHtml(block.arrowEndAnchor ?? "center")}"`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  let visual = `<span class="block-label">${escapeHtml(blockLabel(block))}</span>`;
  if (block.kind === "compound" && block.unionCells?.length) {
    const occupied = new Set(
      block.unionCells.map((cell) => `${cell.x}:${cell.y}`),
    );
    visual = `<span class="union-cells" aria-hidden="true">${block.unionCells
      .map(
        (cell) =>
          `<i style="left:${(cell.x / block.w) * 100}%;top:${(cell.y / block.h) * 100}%;width:${100 / block.w}%;height:${100 / block.h}%;border-top-width:${occupied.has(`${cell.x}:${cell.y - 1}`) ? 0 : "var(--stroke-width)"};border-right-width:${occupied.has(`${cell.x + 1}:${cell.y}`) ? 0 : "var(--stroke-width)"};border-bottom-width:${occupied.has(`${cell.x}:${cell.y + 1}`) ? 0 : "var(--stroke-width)"};border-left-width:${occupied.has(`${cell.x - 1}:${cell.y}`) ? 0 : "var(--stroke-width)"}"></i>`,
      )
      .join("")}</span><span class="block-label">${escapeHtml(blockLabel(block))}</span>`;
  } else if (block.tool === "pen" && block.points?.length) {
    const polygon = block.points
      .map(
        (point) =>
          `${((point.x + 0.5) / block.w) * 100},${((point.y + 0.5) / block.h) * 100}`,
      )
      .join(" ");
    visual = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="${escapeHtml(polygon)}" /></svg>`;
  } else if (block.tool === "arrow") {
    const route = block.points?.length
      ? block.points
      : [
          { x: 0, y: 0 },
          { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
        ];
    const routePoints = route
      .map((point, index) => {
        const position = arrowPointPosition(block, point, index, route.length);
        return `${position.x},${position.y}`;
      })
      .join(" ");
    visual = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="arrow-${escapeHtml(block.id)}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs><polyline points="${escapeHtml(routePoints)}" marker-end="url(#arrow-${escapeHtml(block.id)})" /></svg><span class="block-label">${escapeHtml(block.label)}</span>`;
  }

  const children = (childrenByParent.get(block.id) ?? [])
    .map((child) => exportBlockMarkup(child, screen, childrenByParent, block))
    .join("");
  return `<section class="block block--${escapeHtml(block.tool)} block--${escapeHtml(
    block.kind,
  )}" ${metadata} style="${style}" aria-label="${escapeHtml(blockLabel(block))}">${visual}${children}</section>`;
}

export function buildScreenHtml(screen: StudioScreen): string {
  const childrenByParent = new Map<string | undefined, StudioBlock[]>();
  screen.blocks.forEach((block) => {
    const parentExists = block.parentId
      ? screen.blocks.some((candidate) => candidate.id === block.parentId)
      : false;
    const key = parentExists ? block.parentId : undefined;
    childrenByParent.set(key, [...(childrenByParent.get(key) ?? []), block]);
  });
  const markup = (childrenByParent.get(undefined) ?? [])
    .map((block) => exportBlockMarkup(block, screen, childrenByParent))
    .join("\n");
  const css = `*{box-sizing:border-box}body{margin:0;padding:32px;background:#f4f0e7;color:#20201d;font-family:Arial,sans-serif}.wireframe{position:relative;width:min(${screen.grid.width}px,100%);aspect-ratio:${screen.grid.width}/${screen.grid.height};margin:auto;overflow:hidden;background:#fbf9f4;box-shadow:0 12px 40px #2f271c1a}.block{position:absolute;display:flex;align-items:center;justify-content:center;border:var(--stroke-width) solid var(--stroke);border-radius:var(--radius);background:color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent);color:#20201d}.block--text,.block--arrow,.block--pen{border-color:transparent;background:transparent;color:var(--ink)}.block-label{position:relative;z-index:2;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:inherit;font-size:12px;font-weight:600}.block--text .block-label{padding:2px 4px;border-radius:2px;background:#fbf9f4e6;overflow-wrap:anywhere}.block svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 0 1.5px #fbf9f4) drop-shadow(0 0 1.5px #fbf9f4)}.block svg line,.block svg polyline,.block svg polygon{fill:none;stroke:var(--ink);stroke-width:2;vector-effect:non-scaling-stroke}.block svg marker path{fill:var(--ink);stroke:none}.block svg polygon{fill:color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent);stroke:var(--ink)}.union-cells{position:absolute;inset:0}.union-cells i{position:absolute;border:var(--stroke-width) solid var(--stroke);background:color-mix(in srgb,var(--fill) calc(var(--opacity)*100%),transparent)}.block--compound{border:0;background:transparent}@media(max-width:640px){body{padding:12px}}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(screen.name)} · Gridcraft wireframe</title>
  <meta name="generator" content="Gridcraft">
  <style>${css}</style>
</head>
<body>
  <main class="wireframe" aria-label="${escapeHtml(screen.name)} wireframe" data-grid-columns="${screen.grid.columns}" data-grid-rows="${screen.grid.rows}" data-screen-width="${screen.grid.width}" data-screen-height="${screen.grid.height}">
${markup}
  </main>
</body>
</html>`;
}

function defaultLabel(tool: Exclude<Tool, "select">) {
  if (tool === "text") return "Text label";
  if (tool === "arrow") return "Flow";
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
    label: defaultLabel(tool),
    color: tool === "text" || tool === "arrow" || tool === "pen" ? "#2e2c28" : "#d9c6a5",
    opacity: tool === "block" ? 28 : 100,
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
  const parent = forceSibling
    ? undefined
    : blocks
        .filter((candidate) => rectContains(candidate, provisional))
        .sort((a, b) => blockArea(a) - blockArea(b))[0];
  if (parent) provisional.parentId = parent.id;
  return provisional;
}

function blockLabel(block: StudioBlock) {
  if (block.label) return block.label;
  const names: Partial<Record<BlockKind, string>> = {
    container: "Container",
    image: "Image",
    button: "Button",
    input: "Input",
    card: "Card",
    navigation: "Navigation",
    video: "Video",
    slider: "Slider",
    compound: "Union",
  };
  return names[block.kind] ?? "Block";
}

function blockGlyph(kind: BlockKind) {
  const glyphs: Partial<Record<BlockKind, string>> = {
    image: "▧",
    button: "Button",
    input: "Input field",
    navigation: "☰",
    video: "▶",
    slider: "—●—",
  };
  return glyphs[kind] ?? "";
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

function anchorOffset(anchor: TextAnchor = "center") {
  return {
    x: anchor.endsWith("left") ? 0 : anchor.endsWith("right") ? 1 : 0.5,
    y: anchor.startsWith("top") ? 0 : anchor.startsWith("bottom") ? 1 : 0.5,
  };
}

function arrowPointPosition(
  block: StudioBlock,
  point: GridCell,
  index: number,
  count: number,
) {
  const offset =
    index === 0
      ? anchorOffset(block.arrowStartAnchor)
      : index === count - 1
        ? anchorOffset(block.arrowEndAnchor)
        : { x: 0.5, y: 0.5 };
  return {
    x: ((point.x + offset.x) / block.w) * 100,
    y: ((point.y + offset.y) / block.h) * 100,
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

export function WireframeStudio() {
  const [project, setProject] = useState<ProjectState>(makeInitialProject);
  const [hydrated, setHydrated] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [interaction, setInteraction] = useState<Interaction | null>(null);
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
  const [notice, setNotice] = useState("Ready");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const canvasRef = useRef<HTMLDivElement>(null);
  const leftToggleRef = useRef<HTMLButtonElement>(null);
  const rightToggleRef = useRef<HTMLButtonElement>(null);
  const leftCloseRef = useRef<HTMLButtonElement>(null);
  const rightCloseRef = useRef<HTMLButtonElement>(null);
  const historyRef = useRef<ProjectState[]>([]);
  const futureRef = useRef<ProjectState[]>([]);
  const futureBeforeInteractionRef = useRef<ProjectState[]>([]);
  const inspectorEditStartRef = useRef<ProjectState | null>(null);
  const projectRef = useRef(project);
  const interactionRef = useRef<Interaction | null>(null);

  const activeScreen =
    project.screens.find((screen) => screen.id === project.activeScreenId) ??
    project.screens[0];
  const selectedBlocks = useMemo(
    () =>
      activeScreen?.blocks.filter((block) => selectedIds.includes(block.id)) ?? [],
    [activeScreen, selectedIds],
  );
  const primaryBlock = selectedBlocks[selectedBlocks.length - 1];
  const paintOrder = useMemo(
    () => treePaintOrder(activeScreen?.blocks ?? []),
    [activeScreen],
  );

  const openDrawer = useCallback((side: "left" | "right") => {
    if (side === "left") {
      setLeftOpen(true);
      if (window.innerWidth <= 880) setRightOpen(false);
    } else {
      setRightOpen(true);
      if (window.innerWidth <= 880) setLeftOpen(false);
    }
    window.requestAnimationFrame(() => {
      (side === "left" ? leftCloseRef : rightCloseRef).current?.focus();
    });
  }, []);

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
    const collapseDrawersForCompactViewport = () => {
      const isCompact = window.innerWidth <= 880;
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
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (isStoredProject(parsed)) {
            setProject(parsed);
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
    setProject(previous);
    setSelectedIds([]);
    setNotice("Undid last change");
  }, []);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(cloneProject(projectRef.current));
    projectRef.current = next;
    setProject(next);
    setSelectedIds([]);
    setNotice("Redid last change");
  }, []);

  const cancelActiveInteraction = useCallback((message = "Gesture cancelled") => {
    if (!interactionRef.current) return false;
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
    return true;
  }, []);

  const pointToCell = useCallback(
    (clientX: number, clientY: number): GridCell | null => {
      const canvas = canvasRef.current;
      if (!canvas || !activeScreen) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: clamp(
          Math.floor(((clientX - rect.left) / rect.width) * activeScreen.grid.columns),
          0,
          activeScreen.grid.columns - 1,
        ),
        y: clamp(
          Math.floor(((clientY - rect.top) / rect.height) * activeScreen.grid.rows),
          0,
          activeScreen.grid.rows - 1,
        ),
      };
    },
    [activeScreen],
  );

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

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !activeScreen) return;
    const cell = pointToCell(event.clientX, event.clientY);
    if (!cell) return;
    if (tool === "select") {
      setSelectedIds([]);
      return;
    }
    event.preventDefault();
    const nextInteraction: DrawInteraction = {
      mode: "draw",
      start: cell,
      current: cell,
      tool,
      points: [cell],
      forceSibling: event.altKey,
    };
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
    setPreviewRect(normalizeRect(cell, cell));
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
    if (event.altKey) {
      event.preventDefault();
      const stack = activeScreen.blocks
        .filter(
          (candidate) =>
            cell.x >= candidate.x &&
            cell.x < candidate.x + candidate.w &&
            cell.y >= candidate.y &&
            cell.y < candidate.y + candidate.h,
        )
        .reverse();
      const selectedIndex = stack.findIndex((candidate) =>
        selectedIds.includes(candidate.id),
      );
      const next = stack[(selectedIndex + 1 + stack.length) % stack.length] ?? block;
      setSelectedIds([next.id]);
      setNotice(`Selected ${blockLabel(next)} in stack`);
      return;
    }
    let nextSelection: string[];
    if (event.shiftKey) {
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
      forceSibling: event.altKey,
    };
    interactionRef.current = nextInteraction;
    setInteraction(nextInteraction);
  };

  const onResizePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    block: StudioBlock,
    handle: Handle,
  ) => {
    if (!activeScreen || !isResizableBlock(block)) return;
    event.preventDefault();
    event.stopPropagation();
    const cell = pointToCell(event.clientX, event.clientY);
    if (!cell) return;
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

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const active = interactionRef.current;
      const screen = projectRef.current.screens.find(
        (item) => item.id === projectRef.current.activeScreenId,
      );
      if (!active || !screen) return;
      const cell = pointToCell(event.clientX, event.clientY);
      if (!cell) return;

      if (active.mode === "draw") {
        const points =
          active.tool === "pen" &&
          active.points[active.points.length - 1]?.x !== cell.x &&
          active.points[active.points.length - 1]?.y !== cell.y
            ? [...active.points, cell]
            : active.tool === "pen" &&
                (active.points[active.points.length - 1]?.x !== cell.x ||
                  active.points[active.points.length - 1]?.y !== cell.y)
              ? [...active.points, cell]
              : active.points;
        const updated = { ...active, current: cell, points };
        interactionRef.current = updated;
        setInteraction(updated);
        setPreviewRect(
          active.tool === "pen" && points.length
            ? {
                x: Math.min(...points.map((point) => point.x)),
                y: Math.min(...points.map((point) => point.y)),
                w:
                  Math.max(...points.map((point) => point.x)) -
                  Math.min(...points.map((point) => point.x)) +
                  1,
                h:
                  Math.max(...points.map((point) => point.y)) -
                  Math.min(...points.map((point) => point.y)) +
                  1,
              }
            : normalizeRect(active.start, cell),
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

      const dx = cell.x - active.start.x;
      const dy = cell.y - active.start.y;
      const { original, handle } = active;
      let left = original.x;
      let top = original.y;
      let right = original.x + original.w;
      let bottom = original.y + original.h;
      const descendantIds = getDescendantIds(screen, active.blockId);
      const descendants = screen.blocks.filter((block) => descendantIds.has(block.id));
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
      if (handle.includes("w")) {
        left = clamp(original.x + dx, 0, Math.min(right - 1, minimumChildX));
      }
      if (handle.includes("e")) {
        right = clamp(
          original.x + original.w + dx,
          Math.max(left + 1, maximumChildRight),
          screen.grid.columns,
        );
      }
      if (handle.includes("n")) {
        top = clamp(original.y + dy, 0, Math.min(bottom - 1, minimumChildY));
      }
      if (handle.includes("s")) {
        bottom = clamp(
          original.y + original.h + dy,
          Math.max(top + 1, maximumChildBottom),
          screen.grid.rows,
        );
      }
      updateActiveScreen(
        (current) => ({
          ...current,
          blocks: current.blocks.map((block) =>
            block.id === active.blockId
              ? { ...block, x: left, y: top, w: right - left, h: bottom - top }
              : block,
          ),
        }),
        undefined,
        false,
      );
    };

    const onPointerUp = () => {
      const active = interactionRef.current;
      if (!active) return;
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
                ? [
                    active.start,
                    { x: active.current.x, y: active.start.y },
                    active.current,
                  ].filter(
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
            return;
          }
          const block = createBlock(
            active.tool,
            rect,
            currentScreen.blocks,
            relativePoints.length ? relativePoints : undefined,
            active.forceSibling,
          );
          updateActiveScreen(
            (screen) => ({ ...screen, blocks: [...screen.blocks, block] }),
            `${active.tool === "block" ? "Block" : blockLabel(block)} added`,
            false,
          );
          setSelectedIds([block.id]);
          if (active.tool === "text") openDrawer("right");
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
          setNotice("Selected");
          interactionRef.current = null;
          setInteraction(null);
          setPreviewRect(null);
          return;
        }
        updateActiveScreen(
          (screen) => ({
            ...screen,
            blocks: screen.blocks.map((block) => {
              if (!active.rootIds.includes(block.id)) return block;
              const descendants = getDescendantIds(screen, block.id);
              const parent = active.forceSibling
                ? undefined
                : screen.blocks
                    .filter(
                      (candidate) =>
                        !descendants.has(candidate.id) &&
                        !active.blockIds.includes(candidate.id) &&
                        rectContains(candidate, block),
                    )
                    .sort((a, b) => blockArea(a) - blockArea(b))[0];
              return { ...block, parentId: parent?.id };
            }),
          }),
          undefined,
          false,
        );
        setNotice("Moved on grid");
      } else {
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
          return;
        }
        setNotice("Resized on grid");
      }
      interactionRef.current = null;
      futureBeforeInteractionRef.current = [];
      setSaveStatus("saving");
      setInteraction(null);
      setPreviewRect(null);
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
  }, [cancelActiveInteraction, openDrawer, pointToCell, updateActiveScreen]);

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const deleteIds = allDescendants(selectedIds);
    updateActiveScreen(
      (screen) => ({
        ...screen,
        blocks: screen.blocks.filter((block) => !deleteIds.includes(block.id)),
      }),
      `${deleteIds.length} element${deleteIds.length === 1 ? "" : "s"} removed`,
    );
    setSelectedIds([]);
  }, [allDescendants, selectedIds, updateActiveScreen]);

  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selectedIds.length || !activeScreen) return;
      const ids = allDescendants(selectedIds);
      const blocks = activeScreen.blocks.filter((block) => ids.includes(block.id));
      const safeDx = clamp(
        dx,
        -Math.min(...blocks.map((block) => block.x)),
        Math.min(...blocks.map((block) => activeScreen.grid.columns - block.x - block.w)),
      );
      const safeDy = clamp(
        dy,
        -Math.min(...blocks.map((block) => block.y)),
        Math.min(...blocks.map((block) => activeScreen.grid.rows - block.y - block.h)),
      );
      updateActiveScreen(
        (screen) => ({
          ...screen,
          blocks: screen.blocks.map((block) =>
            ids.includes(block.id)
              ? { ...block, x: block.x + safeDx, y: block.y + safeDy }
              : block,
          ),
        }),
        "Nudged on grid",
      );
    },
    [activeScreen, allDescendants, selectedIds, updateActiveScreen],
  );

  const resizeSelectedByKeyboard = useCallback(
    (dw: number, dh: number) => {
      if (!primaryBlock || !activeScreen) return;
      if (!isResizableBlock(primaryBlock)) {
        setNotice("This shape keeps its authored geometry");
        return;
      }
      const descendants = getDescendantIds(activeScreen, primaryBlock.id);
      const childBlocks = activeScreen.blocks.filter((block) => descendants.has(block.id));
      const minimumWidth = childBlocks.length
        ? Math.max(...childBlocks.map((block) => block.x + block.w)) - primaryBlock.x
        : 1;
      const minimumHeight = childBlocks.length
        ? Math.max(...childBlocks.map((block) => block.y + block.h)) - primaryBlock.y
        : 1;
      updateActiveScreen(
        (screen) => ({
          ...screen,
          blocks: screen.blocks.map((block) =>
            block.id === primaryBlock.id
              ? {
                  ...block,
                  w: clamp(
                    block.w + dw,
                    Math.max(1, minimumWidth),
                    screen.grid.columns - block.x,
                  ),
                  h: clamp(
                    block.h + dh,
                    Math.max(1, minimumHeight),
                    screen.grid.rows - block.y,
                  ),
                }
              : block,
          ),
        }),
        "Resized on grid",
      );
    },
    [activeScreen, primaryBlock, updateActiveScreen],
  );

  const duplicateSelected = useCallback(() => {
    if (!selectedIds.length || !activeScreen) return;
    const sourceIds = allDescendants(selectedIds);
    const sourceBlocks = activeScreen.blocks.filter((block) =>
      sourceIds.includes(block.id),
    );
    const idMap = new Map<string, string>();
    sourceBlocks.forEach((block) => idMap.set(block.id, makeId("block")));
    const copies = sourceBlocks.map((block) => ({
      ...block,
      id: idMap.get(block.id) as string,
      x: Math.min(block.x + 1, activeScreen.grid.columns - block.w),
      y: Math.min(block.y + 1, activeScreen.grid.rows - block.h),
      parentId: block.parentId ? idMap.get(block.parentId) ?? block.parentId : undefined,
    }));
    updateActiveScreen(
      (screen) => ({ ...screen, blocks: [...screen.blocks, ...copies] }),
      "Selection duplicated",
    );
    setSelectedIds(copies.map((block) => block.id));
  }, [activeScreen, allDescendants, selectedIds, updateActiveScreen]);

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
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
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
        if (cancelActiveInteraction()) return;
        if (window.innerWidth <= 880 && (leftOpen || rightOpen)) {
          if (leftOpen) closeDrawer("left");
          else closeDrawer("right");
          return;
        }
        setSelectedIds([]);
        setTool("select");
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
      if (!mod && shortcuts[key]) setTool(shortcuts[key] as Tool);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cancelActiveInteraction,
    closeDrawer,
    deleteSelected,
    duplicateSelected,
    leftOpen,
    nudgeSelected,
    redo,
    reorderSelected,
    resizeSelectedByKeyboard,
    rightOpen,
    selectedIds.length,
    undo,
  ]);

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
              blocks: [],
              grid: { ...(template?.grid ?? DEFAULT_GRID) },
            },
          ],
        };
      },
      "New screen added",
    );
    setSelectedIds([]);
  };

  const duplicateScreen = (screenId: string) => {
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
        screens: [
          ...current.screens,
          {
            ...source,
            id,
            name: `${source.name} copy`,
            blocks,
          },
        ],
      }),
      "Screen duplicated",
    );
    setSelectedIds([]);
  };

  const renameScreen = (screenId: string) => {
    const screen = project.screens.find((item) => item.id === screenId);
    if (!screen) return;
    const nextName = window.prompt("Name this screen", screen.name)?.trim();
    if (!nextName || nextName === screen.name) return;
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
      setNotice("A project needs at least one screen");
      return;
    }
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
    setSelectedIds([]);
  };

  const updateGrid = (patch: Partial<GridSettings>) => {
    updateActiveScreen(
      (screen) => {
        const grid = { ...screen.grid, ...patch };
        const fidelityChanged =
          grid.columns !== screen.grid.columns || grid.rows !== screen.grid.rows;
        const scaleX = grid.columns / screen.grid.columns;
        const scaleY = grid.rows / screen.grid.rows;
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
                x: clamp(Math.round(point.x * pointScaleX), 0, w - 1),
                y: clamp(Math.round(point.y * pointScaleY), 0, h - 1),
              })),
              w,
              h,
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
              points,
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
                  points: block.points?.map((point) => ({
                    x: clamp(point.x, 0, w - 1),
                    y: clamp(point.y, 0, h - 1),
                  })),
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
      patch.columns !== undefined || patch.rows !== undefined
        ? "Grid fidelity remapped"
        : "Grid settings updated",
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
          const desiredDelta = Math.round(rawValue) - current[key];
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

  const updateSpecializedPoints = (points: GridCell[], message: string) => {
    if (!primaryBlock) return;
    if (!specializedPointsAreValid(primaryBlock.tool, points)) {
      setNotice(
        primaryBlock.tool === "arrow"
          ? "Arrow segments and endpoints must remain distinct"
          : "Pen vertices must form a non-crossing shape with visible area",
      );
      return;
    }
    updateSelectedBlocks({ points }, message);
  };

  const unionSelection = () => {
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

  const fitCanvas = () => {
    const host = canvasRef.current?.parentElement;
    if (!host || !activeScreen) return;
    const availableWidth = Math.max(300, host.clientWidth - 96);
    const availableHeight = Math.max(300, host.clientHeight - 96);
    setZoom(
      clamp(
        Math.min(
          availableWidth / activeScreen.grid.width,
          availableHeight / activeScreen.grid.height,
        ),
        0.25,
        1.5,
      ),
    );
    setNotice("Canvas fitted");
  };

  const onCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!activeScreen) return;
    if (event.target !== event.currentTarget) return;
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      event.stopPropagation();
      setKeyboardCursor((current) => ({
        x: clamp(
          current.x +
            (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0),
          0,
          activeScreen.grid.columns - 1,
        ),
        y: clamp(
          current.y +
            (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0),
          0,
          activeScreen.grid.rows - 1,
        ),
      }));
      setNotice("Keyboard cursor moved");
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && tool !== "select") {
      event.preventDefault();
      event.stopPropagation();
      const desiredWidth = tool === "text" || tool === "arrow" ? 3 : 2;
      const desiredHeight = tool === "text" ? 1 : 2;
      const minimumFootprint =
        tool === "arrow" || tool === "pen" ? 2 : 1;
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
          : tool === "pen"
            ? [
                { x: 0, y: Math.max(0, rect.h - 1) },
                { x: Math.max(0, rect.w - 1), y: 0 },
                {
                  x: Math.max(0, rect.w - 1),
                  y: Math.max(0, rect.h - 1),
                },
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
      if (tool === "text") openDrawer("right");
    }
  };

  const exportHtml = () => {
    if (!activeScreen) return;
    const html = buildScreenHtml(activeScreen);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = `${safeFilename(activeScreen.name)}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    setNotice("HTML exported");
  };

  const canvasStyle = useMemo(
    () =>
      ({
        width: activeScreen?.grid.width,
        height: activeScreen?.grid.height,
        transform: `scale(${zoom})`,
        "--grid-columns": activeScreen?.grid.columns,
        "--grid-rows": activeScreen?.grid.rows,
        "--grid-gap": `${activeScreen?.grid.gap ?? 0}px`,
      }) as CSSProperties,
    [activeScreen, zoom],
  );

  if (!activeScreen) return null;

  return (
    <main
      className={[
        "wf-studio",
        leftOpen ? "wf-studio--left-open" : "wf-studio--left-closed",
        rightOpen ? "wf-studio--right-open" : "wf-studio--right-closed",
      ].join(" ")}
      data-testid="wireframe-studio"
    >
      <header className="wf-topbar">
        <div className="wf-brand" aria-label="Gridcraft home">
          <span className="wf-brand__mark" aria-hidden="true">✣</span>
          <span className="wf-brand__name">Gridcraft</span>
          <span className="wf-brand__edition">Studio</span>
        </div>
        <div className="wf-document-title">
          <span className="wf-document-title__project">Untitled project</span>
          <span className="wf-document-title__divider" aria-hidden="true">/</span>
          <strong>{activeScreen.name}</strong>
        </div>
        <div className="wf-topbar__actions">
          <button
            className="wf-icon-button"
            type="button"
            onClick={undo}
            aria-label="Undo"
            title="Undo (⌘Z)"
          >
            ↶
          </button>
          <button
            className="wf-icon-button"
            type="button"
            onClick={redo}
            aria-label="Redo"
            title="Redo (⇧⌘Z)"
          >
            ↷
          </button>
          <span className="wf-topbar__rule" aria-hidden="true" />
          <button className="wf-button wf-button--export" type="button" onClick={exportHtml}>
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
              type="button"
              className="wf-icon-button wf-icon-button--small"
              onClick={addScreen}
              aria-label="Add screen"
              title="Add screen"
            >
              +
            </button>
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
        <div className="wf-screen-list" data-testid="screen-list">
          {project.screens.map((screen, index) => (
            <div
              className={[
                "wf-screen-item",
                screen.id === activeScreen.id ? "wf-screen-item--active" : "",
              ].join(" ")}
              key={screen.id}
            >
              <button
                type="button"
                className="wf-screen-item__select"
                onClick={() => {
                  if (screen.id !== activeScreen.id) {
                    commit(
                      (current) => ({ ...current, activeScreenId: screen.id }),
                      `${screen.name} opened`,
                    );
                  }
                  setSelectedIds([]);
                }}
                aria-current={screen.id === activeScreen.id ? "page" : undefined}
                data-testid={`screen-${screen.id}`}
              >
                <span className="wf-screen-item__number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="wf-screen-item__name">{screen.name}</span>
                <span className="wf-screen-item__count">{screen.blocks.length}</span>
              </button>
              <div className="wf-screen-item__actions">
                <button
                  type="button"
                  onClick={() => renameScreen(screen.id)}
                  aria-label={`Rename ${screen.name}`}
                  title="Rename"
                >
                  ✎
                </button>
                <button
                  type="button"
                  onClick={() => duplicateScreen(screen.id)}
                  aria-label={`Duplicate ${screen.name}`}
                  title="Duplicate"
                >
                  ⧉
                </button>
                <button
                  type="button"
                  onClick={() => deleteScreen(screen.id)}
                  aria-label={`Delete ${screen.name}`}
                  title="Delete"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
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

      <section
        className="wf-workspace"
        aria-label="Wireframe workspace"
        inert={compact && (leftOpen || rightOpen) ? true : undefined}
      >
        <div className="wf-tool-rail" role="toolbar" aria-label="Drawing tools">
          {TOOL_META.map((item) => (
            <button
              type="button"
              key={item.id}
              className={[
                "wf-tool-button",
                tool === item.id ? "wf-tool-button--active" : "",
              ].join(" ")}
              onClick={() => setTool(item.id)}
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
            disabled={selectedIds.length < 2}
            aria-label="Union selected blocks"
            title="Union selected blocks"
          >
            <span className="wf-tool-button__symbol wf-tool-button__symbol--union" aria-hidden="true">▦</span>
            <span className="wf-tool-button__label">Union</span>
          </button>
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

          <div className="wf-canvas-scroll">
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
                  then press Enter or Space to place an element.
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

                {canvasFocused && tool !== "select" && (
                  <span
                    className="wf-keyboard-cursor"
                    style={{
                      left: `${(keyboardCursor.x / activeScreen.grid.columns) * 100}%`,
                      top: `${(keyboardCursor.y / activeScreen.grid.rows) * 100}%`,
                      width: `${100 / activeScreen.grid.columns}%`,
                      height: `${100 / activeScreen.grid.rows}%`,
                    }}
                    aria-hidden="true"
                  />
                )}

                {!activeScreen.blocks.length && !interaction && (
                  <div className="wf-empty-canvas">
                    <span className="wf-empty-canvas__gesture" aria-hidden="true">↘</span>
                    <strong>Draw your first block</strong>
                    <span>Choose Block, then drag across the grid.</span>
                    <button type="button" onClick={() => setTool("block")}>
                      Start with a block
                    </button>
                  </div>
                )}

                {activeScreen.blocks.map((block, index) => {
                  const isSelected = selectedIds.includes(block.id);
                  const parent = block.parentId
                    ? activeScreen.blocks.find((candidate) => candidate.id === block.parentId)
                    : undefined;
                  const style = {
                    left: `${(block.x / activeScreen.grid.columns) * 100}%`,
                    top: `${(block.y / activeScreen.grid.rows) * 100}%`,
                    width: `${(block.w / activeScreen.grid.columns) * 100}%`,
                    height: `${(block.h / activeScreen.grid.rows) * 100}%`,
                    "--block-color": block.color,
                    "--block-ink": contrastSafeInk(block.color),
                    "--block-opacity": `${block.opacity / 100}`,
                    "--block-border": block.borderColor,
                    "--block-border-width": `${block.borderWidth}px`,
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
                          setTool("select");
                        }
                      }}
                      data-testid={`block-${block.id}`}
                      data-parent-id={block.parentId}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={`${block.tool} ${block.kind}, ${blockLabel(block)}, column ${block.x + 1}, row ${block.y + 1}, ${block.w} by ${block.h} cells${parent ? `, nested inside ${blockLabel(parent)}` : ", top level"}`}
                    >
                      {block.kind === "compound" && block.unionCells ? (
                        <div className="wf-union-shape" aria-hidden="true">
                          {block.unionCells.map((cell) => {
                            const occupied = new Set(
                              block.unionCells?.map((item) => `${item.x}:${item.y}`),
                            );
                            return (
                              <i
                                key={`${cell.x}:${cell.y}`}
                                style={
                                  {
                                    left: `${(cell.x / block.w) * 100}%`,
                                    top: `${(cell.y / block.h) * 100}%`,
                                    width: `${100 / block.w}%`,
                                    height: `${100 / block.h}%`,
                                    borderTopWidth: occupied.has(`${cell.x}:${cell.y - 1}`) ? 0 : block.borderWidth,
                                    borderRightWidth: occupied.has(`${cell.x + 1}:${cell.y}`) ? 0 : block.borderWidth,
                                    borderBottomWidth: occupied.has(`${cell.x}:${cell.y + 1}`) ? 0 : block.borderWidth,
                                    borderLeftWidth: occupied.has(`${cell.x - 1}:${cell.y}`) ? 0 : block.borderWidth,
                                  } as CSSProperties
                                }
                              />
                            );
                          })}
                        </div>
                      ) : null}

                      {block.tool === "arrow" ? (
                        <div className="wf-arrow-content">
                          <span>{block.label}</span>
                          {(block.points ?? [
                            { x: 0, y: 0 },
                            { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
                          ])
                            .slice(0, -1)
                            .map((point, pointIndex) => {
                              const fullPoints = block.points ?? [
                                { x: 0, y: 0 },
                                {
                                  x: Math.max(0, block.w - 1),
                                  y: Math.max(0, block.h - 1),
                                },
                              ];
                              const next = fullPoints[pointIndex + 1];
                              const startPosition = arrowPointPosition(
                                block,
                                point,
                                pointIndex,
                                fullPoints.length,
                              );
                              const endPosition = arrowPointPosition(
                                block,
                                next,
                                pointIndex + 1,
                                fullPoints.length,
                              );
                              const dx = endPosition.x - startPosition.x;
                              const dy = endPosition.y - startPosition.y;
                              return (
                                <i
                                  key={`${pointIndex}-${point.x}-${point.y}`}
                                  aria-hidden="true"
                                  style={{
                                    left: `${startPosition.x}%`,
                                    top: `${startPosition.y}%`,
                                    width: `${Math.sqrt(dx * dx + dy * dy)}%`,
                                    transform: `rotate(${Math.atan2(dy, dx) * (180 / Math.PI)}deg)`,
                                  }}
                                />
                              );
                            })}
                          {(() => {
                            const points = block.points ?? [
                              { x: 0, y: 0 },
                              { x: Math.max(0, block.w - 1), y: Math.max(0, block.h - 1) },
                            ];
                            const end = points[points.length - 1];
                            const before = points[Math.max(0, points.length - 2)];
                            const endPosition = arrowPointPosition(
                              block,
                              end,
                              points.length - 1,
                              points.length,
                            );
                            const beforePosition = arrowPointPosition(
                              block,
                              before,
                              Math.max(0, points.length - 2),
                              points.length,
                            );
                            const angle =
                              Math.atan2(
                                endPosition.y - beforePosition.y,
                                endPosition.x - beforePosition.x,
                              ) *
                              (180 / Math.PI);
                            return (
                              <b
                                aria-hidden="true"
                                style={{
                                  left: `${endPosition.x}%`,
                                  top: `${endPosition.y}%`,
                                  transform: `translate(-50%, -50%) rotate(${angle}deg)`,
                                }}
                              >
                                →
                              </b>
                            );
                          })()}
                        </div>
                      ) : block.tool === "pen" ? (
                        <div className="wf-pen-content" aria-label={block.label || "Pen path"}>
                          <span
                            className="wf-pen-content__fill"
                            style={{
                              clipPath: `polygon(${(block.points ?? [])
                                .map(
                                  (point) =>
                                    `${((point.x + 0.5) / block.w) * 100}% ${((point.y + 0.5) / block.h) * 100}%`,
                                )
                                .join(",")})`,
                            }}
                            aria-hidden="true"
                          />
                          {block.points?.map((point, pointIndex) => {
                            const next =
                              block.points?.[(pointIndex + 1) % block.points.length];
                            const x = ((point.x + 0.5) / block.w) * 100;
                            const y = ((point.y + 0.5) / block.h) * 100;
                            const dx = next ? ((next.x - point.x) / block.w) * 100 : 0;
                            const dy = next ? ((next.y - point.y) / block.h) * 100 : 0;
                            return (
                              <i
                                key={`${pointIndex}-${point.x}-${point.y}`}
                                style={
                                  {
                                    left: `${x}%`,
                                    top: `${y}%`,
                                    width: next ? `${Math.sqrt(dx * dx + dy * dy)}%` : "4px",
                                    transform: next
                                      ? `rotate(${Math.atan2(dy, dx) * (180 / Math.PI)}deg)`
                                      : undefined,
                                  } as CSSProperties
                                }
                              />
                            );
                          })}
                        </div>
                      ) : (
                        <>
                          {blockGlyph(block.kind) && (
                            <span className="wf-block__glyph" aria-hidden="true">
                              {blockGlyph(block.kind)}
                            </span>
                          )}
                          {(block.label || block.tool === "text") && (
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
                          {block.kind === "image" && (
                            <span className="wf-block__image-line" aria-hidden="true" />
                          )}
                        </>
                      )}

                      {parent && (
                        <span className="wf-block__nest-mark" title={`Inside ${blockLabel(parent)}`}>
                          ↳
                        </span>
                      )}

                      {isSelected && selectedIds.length === 1 && (
                        <>
                          <span className="wf-block__measure wf-block__measure--top">
                            {block.w}c
                          </span>
                          <span className="wf-block__measure wf-block__measure--side">
                            {block.h}r
                          </span>
                          {isResizableBlock(block) &&
                            HANDLES.map((handle) => (
                              <button
                                type="button"
                                key={handle}
                                className={`wf-resize-handle wf-resize-handle--${handle}`}
                                onPointerDown={(event) =>
                                  onResizePointerDown(event, block, handle)
                                }
                                aria-label={`Resize ${blockLabel(block)} from ${handle}`}
                                data-testid={`resize-${handle}`}
                                tabIndex={-1}
                              />
                            ))}
                        </>
                      )}
                    </div>
                  );
                })}

                {previewRect && (
                  <div
                    className={`wf-draw-preview wf-draw-preview--${interaction?.mode === "draw" ? interaction.tool : "block"}`}
                    style={{
                      left: `${(previewRect.x / activeScreen.grid.columns) * 100}%`,
                      top: `${(previewRect.y / activeScreen.grid.rows) * 100}%`,
                      width: `${(previewRect.w / activeScreen.grid.columns) * 100}%`,
                      height: `${(previewRect.h / activeScreen.grid.rows) * 100}%`,
                    }}
                    aria-hidden="true"
                  >
                    <span>{previewRect.w} × {previewRect.h}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="wf-canvas-controls">
            <button type="button" onClick={() => setZoom((value) => clamp(value - 0.1, 0.25, 1.5))} aria-label="Zoom out">−</button>
            <output aria-label="Current zoom">{Math.round(zoom * 100)}%</output>
            <button type="button" onClick={() => setZoom((value) => clamp(value + 0.1, 0.25, 1.5))} aria-label="Zoom in">＋</button>
            <span />
            <button type="button" onClick={fitCanvas}>Fit</button>
          </div>

          <div className="wf-statusbar" role="status">
            <span>{notice}</span>
            <span>{activeScreen.grid.columns} × {activeScreen.grid.rows} grid</span>
            <span>{activeScreen.blocks.length} element{activeScreen.blocks.length === 1 ? "" : "s"}</span>
          </div>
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
          <span>{primaryBlock ? "Block" : "Canvas"}</span>
          <span className="wf-panel-heading__actions">
            <span className="wf-panel-heading__meta">
              {selectedIds.length > 1 ? `${selectedIds.length} selected` : primaryBlock ? `#${primaryBlock.id.slice(-4)}` : "Properties"}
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

        {primaryBlock ? (
          <div className="wf-inspector" data-testid="block-inspector">
            <section className="wf-inspector-section">
              <h2>Identity</h2>
              <label className="wf-field">
                <span>Label</span>
                <input
                  type="text"
                  value={primaryBlock.label}
                  onFocus={beginInspectorEdit}
                  onBlur={() => finishInspectorEdit("Label updated")}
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
              {primaryBlock.tool === "arrow" && (
                <div className="wf-field-grid wf-field-grid--two">
                  {(["arrowStartAnchor", "arrowEndAnchor"] as const).map(
                    (anchorKey) => (
                      <label className="wf-field" key={anchorKey}>
                        <span>
                          {anchorKey === "arrowStartAnchor" ? "Start anchor" : "End anchor"}
                        </span>
                        <select
                          value={primaryBlock[anchorKey] ?? "center"}
                          onChange={(event) =>
                            updateSelectedBlocks(
                              { [anchorKey]: event.target.value as TextAnchor },
                              "Arrow anchor updated",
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
                    ),
                  )}
                </div>
              )}
              {(primaryBlock.tool === "arrow" || primaryBlock.tool === "pen") &&
                primaryBlock.points && (
                  <div
                    className="wf-point-editor"
                    role="group"
                    aria-label={
                      primaryBlock.tool === "arrow"
                        ? "Arrow waypoints"
                        : "Pen vertices"
                    }
                  >
                    <span className="wf-point-editor__label">
                      {primaryBlock.tool === "arrow" ? "Waypoints" : "Vertices"}
                    </span>
                    {primaryBlock.points.map((point, pointIndex) => (
                      <div className="wf-point-editor__row" key={pointIndex}>
                        <span>{pointIndex + 1}</span>
                        {(["x", "y"] as const).map((axis) => (
                          <label className="wf-number-field" key={axis}>
                            <span>{axis.toUpperCase()}</span>
                            <input
                              type="number"
                              min="0"
                              max={axis === "x" ? primaryBlock.w - 1 : primaryBlock.h - 1}
                              value={point[axis]}
                              onChange={(event) => {
                                const points = primaryBlock.points?.map(
                                  (candidate, index) =>
                                    index === pointIndex
                                      ? {
                                          ...candidate,
                                          [axis]: clamp(
                                            Math.round(Number(event.target.value)),
                                            0,
                                            axis === "x"
                                              ? primaryBlock.w - 1
                                              : primaryBlock.h - 1,
                                          ),
                                        }
                                      : candidate,
                                );
                                if (!points) return;
                                updateSpecializedPoints(
                                  points,
                                  `${
                                    primaryBlock.tool === "arrow"
                                      ? "Waypoint"
                                      : "Vertex"
                                  } updated`,
                                );
                              }}
                            />
                          </label>
                        ))}
                        <button
                          type="button"
                          className="wf-icon-button wf-icon-button--small"
                          disabled={
                            primaryBlock.points!.length <=
                            (primaryBlock.tool === "arrow" ? 2 : 3)
                          }
                          onClick={() =>
                            updateSpecializedPoints(
                              primaryBlock.points!.filter(
                                (_, index) => index !== pointIndex,
                              ),
                              `${
                                primaryBlock.tool === "arrow" ? "Waypoint" : "Vertex"
                              } removed`,
                            )
                          }
                          aria-label={`Remove point ${pointIndex + 1}`}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      disabled={primaryBlock.tool !== "arrow"}
                      onClick={() => {
                        const points = primaryBlock.points ?? [];
                        const end = points[points.length - 1];
                        const candidates: GridCell[] = [];
                        for (let y = 0; y < primaryBlock.h; y += 1) {
                          for (let x = 0; x < primaryBlock.w; x += 1) {
                            candidates.push({ x, y });
                          }
                        }
                        const next = candidates
                          .map((candidate) => [
                            ...points.slice(0, -1),
                            candidate,
                            end,
                          ])
                          .find((candidate) =>
                            specializedPointsAreValid("arrow", candidate),
                          );
                        if (next) updateSpecializedPoints(next, "Waypoint added");
                        else setNotice("No distinct waypoint fits this route");
                      }}
                    >
                      {primaryBlock.tool === "arrow"
                        ? "+ Add waypoint"
                        : "Draw again to add vertices"}
                    </button>
                  </div>
                )}
              <label className="wf-field">
                <span>Style</span>
                <select
                  value={primaryBlock.kind}
                  onChange={(event) =>
                    updateSelectedBlocks(
                      { kind: event.target.value as BlockKind },
                      "Block style updated",
                    )
                  }
                >
                  <option value="plain">Plain block</option>
                  <option value="container">Container</option>
                  <option value="image">Image</option>
                  <option value="button">Button</option>
                  <option value="input">Input</option>
                  <option value="card">Card</option>
                  <option value="navigation">Navigation</option>
                  <option value="video">Video</option>
                  <option value="slider">Slider</option>
                  {primaryBlock.kind === "compound" && <option value="compound">Union</option>}
                </select>
              </label>
            </section>

            <section className="wf-inspector-section">
              <h2>Position</h2>
              <div className="wf-field-grid wf-field-grid--four">
                {(["x", "y", "w", "h"] as const).map((key) => (
                  <label className="wf-number-field" key={key}>
                    <span>{key.toUpperCase()}</span>
                    <input
                      type="number"
                      min={key === "w" || key === "h" ? 1 : 0}
                      max={
                        key === "x" || key === "w"
                          ? activeScreen.grid.columns
                          : activeScreen.grid.rows
                      }
                      value={primaryBlock[key]}
                      disabled={
                        (key === "w" || key === "h") &&
                        !isResizableBlock(primaryBlock)
                      }
                      onChange={(event) => {
                        updatePrimaryGeometry(key, Number(event.target.value));
                      }}
                    />
                  </label>
                ))}
              </div>
            </section>

            <section className="wf-inspector-section">
              <h2>Appearance</h2>
              <div className="wf-color-row" aria-label="Fill color">
                {COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={primaryBlock.color === color ? "wf-swatch--active" : ""}
                    style={{ backgroundColor: color }}
                    onClick={() => updateSelectedBlocks({ color }, "Fill updated")}
                    aria-label={`Set fill to ${color}`}
                    aria-pressed={primaryBlock.color === color}
                  />
                ))}
                <label className="wf-color-custom" title="Custom fill">
                  <input
                    type="color"
                    value={primaryBlock.color}
                    onChange={(event) =>
                      updateSelectedBlocks({ color: event.target.value }, "Fill updated")
                    }
                    aria-label="Custom fill color"
                  />
                  +
                </label>
              </div>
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
                <label className="wf-number-field">
                  <span>Width</span>
                  <input
                    type="number"
                    min="0"
                    max="8"
                    value={primaryBlock.borderWidth}
                    onChange={(event) =>
                      updateSelectedBlocks(
                        { borderWidth: clamp(Number(event.target.value), 0, 8) },
                        "Border updated",
                      )
                    }
                  />
                </label>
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
            </section>

            <section className="wf-inspector-section">
              <h2>Structure</h2>
              <div className="wf-structure-note">
                <span>{primaryBlock.parentId ? "Nested block" : "Top level"}</span>
                <small>
                  {primaryBlock.parentId
                    ? `Inside ${blockLabel(activeScreen.blocks.find((item) => item.id === primaryBlock.parentId) ?? primaryBlock)}`
                    : "Drag inside a larger block to nest"}
                </small>
              </div>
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
                <label className="wf-number-field">
                  <span>W</span>
                  <input
                    type="number"
                    min="280"
                    max="1920"
                    value={activeScreen.grid.width}
                    onChange={(event) =>
                      updateGrid({ width: clamp(Number(event.target.value), 280, 1920) })
                    }
                  />
                </label>
                <label className="wf-number-field">
                  <span>H</span>
                  <input
                    type="number"
                    min="280"
                    max="1800"
                    value={activeScreen.grid.height}
                    onChange={(event) =>
                      updateGrid({ height: clamp(Number(event.target.value), 280, 1800) })
                    }
                  />
                </label>
              </div>
            </section>

            <section className="wf-inspector-section">
              <h2>Grid</h2>
              <div className="wf-field-grid wf-field-grid--two">
                <label className="wf-number-field">
                  <span>Columns</span>
                  <input
                    type="number"
                    min="4"
                    max="32"
                    value={activeScreen.grid.columns}
                    onChange={(event) =>
                      updateGrid({ columns: clamp(Number(event.target.value), 4, 32) })
                    }
                  />
                </label>
                <label className="wf-number-field">
                  <span>Rows</span>
                  <input
                    type="number"
                    min="4"
                    max="48"
                    value={activeScreen.grid.rows}
                    onChange={(event) =>
                      updateGrid({ rows: clamp(Number(event.target.value), 4, 48) })
                    }
                  />
                </label>
              </div>
              <label className="wf-range-field">
                <span>Cell gap</span>
                <input
                  type="range"
                  min="0"
                  max="12"
                  value={activeScreen.grid.gap}
                  onChange={(event) =>
                    updateGrid({ gap: Number(event.target.value) })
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

            <section className="wf-inspector-section wf-inspector-section--tip">
              <span className="wf-tip-mark" aria-hidden="true">✦</span>
              <div>
                <h2>Grid-first by design</h2>
                <p>Every element stays aligned as you draw, move, resize, and export.</p>
              </div>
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
            <div><span>Clear selection</span><kbd>Esc</kbd></div>
          </div>
        )}
      </aside>
    </main>
  );
}

export default WireframeStudio;
