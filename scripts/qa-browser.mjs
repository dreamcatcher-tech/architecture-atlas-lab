import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseUrl = process.env.ATLAS_URL ?? "http://127.0.0.1:4174/architecture-atlas-lab/";
const output = process.env.ATLAS_QA_OUTPUT ?? "/tmp/architecture-atlas-qa";
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true });
const receipts = [];

async function openPage(name, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__ATLAS__?.getState().counts.length > 0);
  await page.waitForTimeout(250);
  return { page, errors, name, viewport };
}

async function assertBase(page) {
  const state = await page.evaluate(() => window.__ATLAS__.getState());
  assert.deepEqual(state.counts, [29_952, 14_976, 9_984, 4_992, 2_496, 1]);
  assert.equal(await page.getByRole("tab").count(), 3);
  assert.equal(await page.locator("#candidateMap").getAttribute("role"), "img");
  assert.match(await page.locator("#candidateMap").getAttribute("aria-label"), /52 topology rows/i);
  const duplicateIds = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((element) => element.id);
    return ids.filter((id, index) => ids.indexOf(id) !== index);
  });
  assert.deepEqual(duplicateIds, []);
  const unnamedButtons = await page.evaluate(() => [...document.querySelectorAll("button")]
    .filter((button) => !button.textContent.trim() && !button.getAttribute("aria-label"))
    .length);
  assert.equal(unnamedButtons, 0);
}

{
  const run = await openPage("desktop", { width: 1440, height: 1100 });
  const { page, errors } = run;
  await assertBase(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);

  await page.screenshot({ path: `${output}/desktop-grid.png`, fullPage: true });
  const gridBytes = await page.locator("#candidateMap").evaluate((canvas) => canvas.toDataURL().length);
  assert.ok(gridBytes > 5_000, `grid canvas unexpectedly sparse (${gridBytes})`);

  await page.evaluate(() => window.__ATLAS__.setStage(1));
  assert.equal(await page.locator("#metricSurvivors").textContent(), "14,976");
  await page.getByRole("tab", { name: /Convergence DAG/ }).click();
  await page.waitForTimeout(250);
  assert.ok(await page.locator("#convergenceGraph path").count() >= 10);
  assert.ok(await page.locator("#convergenceGraph .dag-nodes > g").count() >= 10);
  await page.screenshot({ path: `${output}/desktop-dag.png`, fullPage: true });

  await page.locator("#profileSelect").selectOption("strict");
  await page.locator("#orderSelect").selectOption("pruning");
  await page.waitForFunction(() => window.__ATLAS__.getState().counts.length === 7);
  const strictState = await page.evaluate(() => window.__ATLAS__.getState());
  assert.deepEqual(strictState.counts, [29_952, 1_152, 576, 384, 192, 96, 1]);
  await page.waitForFunction(() => document.querySelector("#orderProof")?.textContent.includes("identical"));
  assert.match(await page.locator("#orderProof").textContent(), /identical across 3 orders/);

  await page.evaluate(() => window.__ATLAS__.setStage(6));
  assert.equal(await page.locator("#metricSurvivors").textContent(), "1");
  assert.match(await page.locator("#metricBoundary").textContent(), /Objective rejection/);

  // Show a populated intermediate landscape after proving the one-winner endpoint.
  await page.evaluate(() => window.__ATLAS__.setStage(4));
  await page.getByRole("tab", { name: /Density landscape/ }).click();
  await page.waitForTimeout(500);
  const webglCanvas = page.locator("#landscapeHost canvas");
  assert.equal(await webglCanvas.count(), 1);
  const webglSize = await webglCanvas.evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
  assert.ok(webglSize.width > 500 && webglSize.height > 300, JSON.stringify(webglSize));
  await page.screenshot({ path: `${output}/desktop-landscape.png`, fullPage: true });
  await page.locator("#landscapeHost").screenshot({ path: `${output}/desktop-landscape-canvas.png` });

  await page.evaluate(() => {
    window.__ATLAS__.setView("grid");
    window.__ATLAS__.pinCandidate(0);
  });
  assert.equal(await page.locator("#inspectorTitle").textContent(), "Candidate receipt");
  assert.match(await page.locator("#inspectorBody").textContent(), /A-00000/);

  await page.evaluate(() => window.__ATLAS__.setStage(0));
  await page.locator("#playButton").click();
  await page.waitForFunction(() => window.__ATLAS__.getState().stageIndex > 0, null, { timeout: 3_000 });
  await page.locator("#playButton").click();

  assert.deepEqual(errors, []);
  receipts.push({ name: run.name, viewport: run.viewport, errors: errors.length, state: await page.evaluate(() => window.__ATLAS__.getState()) });
  await page.close();
}

for (const configuration of [
  { name: "tablet", viewport: { width: 834, height: 1194 } },
  { name: "mobile", viewport: { width: 390, height: 844 } },
]) {
  const run = await openPage(configuration.name, configuration.viewport);
  const { page, errors } = run;
  await assertBase(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  await page.evaluate(() => window.__ATLAS__.setStage(4));
  await page.getByRole("tab", { name: /Convergence DAG/ }).click();
  await page.waitForTimeout(200);
  assert.ok(await page.locator("#convergenceGraph path").count() >= 10);
  await page.getByRole("tab", { name: /Exact map/ }).click();
  await page.screenshot({ path: `${output}/${configuration.name}-full.png`, fullPage: true });
  assert.deepEqual(errors, []);
  receipts.push({ name: run.name, viewport: run.viewport, errors: errors.length, overflow: false });
  await page.close();
}

await browser.close();
console.log(JSON.stringify({ status: "PASS", baseUrl, output, receipts }, null, 2));
