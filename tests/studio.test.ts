import assert from "node:assert/strict";
import test from "node:test";

import {
  addBlock,
  addScreen,
  commitHistory,
  createHistory,
  createProject,
  deleteScreen,
  duplicateBlock,
  exportScreenHtml,
  parseProject,
  redoHistory,
  serializeProject,
  undoHistory,
  unionBlocks,
} from "../app/lib/studio";

test("screen operations are immutable and preserve a usable project", () => {
  const original = createProject({ name: "Test" });
  const added = addScreen(original, { name: "Mobile" });
  assert.equal(original.screens.length, 1);
  assert.equal(added.screens.length, 2);
  assert.equal(added.screens[1].grid.columns, original.screens[0].grid.columns);

  const oneLeft = deleteScreen(deleteScreen(added, original.screens[0].id), added.screens[1].id);
  assert.equal(oneLeft.screens.length, 1);
});

test("union converts overlapping rectangles into one normalized cell set", () => {
  const base = createProject().screens[0];
  const withA = addBlock(base, { x: 1, y: 1, width: 3, height: 1 });
  const withB = addBlock(withA, { x: 2, y: 0, width: 1, height: 3 });
  const result = unionBlocks(
    withB,
    withB.blocks.map((block) => block.id),
  );

  assert.ok(result.block);
  assert.equal(result.screen.blocks.length, 1);
  assert.equal(result.block.kind, "compound");
  assert.equal(result.block.width, 3);
  assert.equal(result.block.height, 3);
  assert.equal(result.block.cells?.length, 5);
});

test("duplicating a block assigns a new identity without mutating the source", () => {
  const base = addBlock(createProject().screens[0], {
    x: 1,
    y: 1,
    width: 2,
    height: 2,
  });
  const result = duplicateBlock(base, base.blocks[0].id);
  assert.ok(result.block);
  assert.notEqual(result.block.id, base.blocks[0].id);
  assert.equal(base.blocks.length, 1);
  assert.equal(result.screen.blocks.length, 2);
});

test("serialization safely rejects bad data and normalizes good data", () => {
  const project = createProject({ name: "Round trip" });
  assert.equal(parseProject("{nope"), null);
  assert.equal(parseProject(null), null);
  const parsed = parseProject(serializeProject(project));
  assert.equal(parsed?.name, "Round trip");
  assert.equal(parsed?.screens.length, 1);
});

test("history supports undo and redo without mutating snapshots", () => {
  const initial = createHistory("a", 2);
  const changed = commitHistory(commitHistory(initial, "b"), "c");
  assert.equal(undoHistory(changed).present, "b");
  assert.equal(redoHistory(undoHistory(changed)).present, "c");
  assert.equal(initial.present, "a");
});

test("HTML export is self-contained, semantic, escaped, and exact", () => {
  let screen = createProject().screens[0];
  screen = { ...screen, intent: "Confirm the order & submit payment." };
  screen = addBlock(screen, {
    kind: "button",
    x: 2,
    y: 3,
    width: 4,
    height: 2,
    label: "<Save>",
  });
  const html = exportScreenHtml(screen);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<button\b/);
  assert.match(html, /&lt;Save&gt;/);
  assert.match(html, /data-grid-columns="12"/);
  assert.match(html, /data-screen-intent="Confirm the order &amp; submit payment\."/);
  assert.match(html, /meta name="inlay:handoff"/);
  assert.match(html, /width:960px;height:720px/);
  assert.doesNotMatch(html, /<script\b/);
});

test("HTML export does not allow style values to escape their attribute", () => {
  let screen = createProject().screens[0];
  screen = addBlock(screen, {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    style: { fill: 'red" onmouseover="alert(1)' },
  });
  const html = exportScreenHtml(screen);
  assert.doesNotMatch(html, /\sonmouseover="/);
  assert.match(html, /&quot; onmouseover=&quot;/);
});
