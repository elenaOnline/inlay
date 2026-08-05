import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Inlay editor and product metadata", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(
    html,
    /<title>Inlay — Spatial wireframing, kept simple<\/title>/i,
  );
  assert.match(html, /data-testid="wireframe-studio"/);
  assert.match(html, /aria-label="Drawing tools"/);
  assert.match(html, /Export handoff/);
  assert.match(html, /Screen intent/);
  assert.match(html, /Copy agent note/);
  assert.match(html, /Sketch the structure/);
  assert.match(html, /property="og:image"/);
  assert.match(html, /\/og\.png/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|SkeletonPreview/);
});

test("ships finished product assets and rich export wiring", async () => {
  const [component, page, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/WireframeStudio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    access(new URL("../public/og.png", import.meta.url)),
  ]);

  assert.match(page, /<WireframeStudio \/>/);
  assert.match(layout, /Inlay/);
  assert.match(component, /inlay-studio-project-v1/);
  assert.match(component, /gridcraft-studio-project-v1/);
  assert.match(component, /buildScreenHtml\(activeScreen\)/);
  assert.match(component, /buildAgentHandoffNote\(activeScreen\)/);
  assert.match(component, /data-screen-intent/);
  assert.match(component, /inlay:handoff/);
  assert.match(component, /data-grid-columns/);
  assert.match(component, /data-grid-points/);
  assert.match(component, /data-grid-cells/);
  assert.match(component, /unionCellsAreConnected/);
  assert.match(component, /isStoredProject/);
  assert.match(component, /squareGridMetrics/);
  assert.match(component, /event\.ctrlKey/);
  assert.match(component, /wf-arrow-segment-handle/);
  assert.match(component, /--arrow-stroke-width/);
  assert.match(component, /Block \(default\)/);
  assert.doesNotMatch(component, /label:\s*"Layout"/);
  assert.match(component, /onUnionEdgePointerDown/);
  assert.match(component, /click the first point to close/i);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);

  await assert.rejects(
    access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)),
  );
});
