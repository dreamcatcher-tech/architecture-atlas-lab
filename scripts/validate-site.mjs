import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const required = [
  "index.html",
  "src/app.js",
  "src/styles.css",
  "src/model/space.js",
  "src/model/solver.js",
  "src/model/projections.js",
  "src/views/grid-view.js",
  "src/views/dag-view.js",
  "src/views/landscape-view.js",
  ".github/workflows/pages.yml",
];

const missing = required.filter((path) => !existsSync(resolve(root, path)));
if (missing.length) throw new Error(`Missing required files: ${missing.join(", ")}`);

const html = readFileSync(resolve(root, "index.html"), "utf8");
const css = readFileSync(resolve(root, "src/styles.css"), "utf8");
const workflow = readFileSync(resolve(root, ".github/workflows/pages.yml"), "utf8");
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

for (const marker of [
  "Architecture Atlas",
  "candidate-map",
  "convergence-dag",
  "density-landscape",
  "model-valid",
]) {
  if (!html.includes(marker)) throw new Error(`index.html missing marker: ${marker}`);
}

for (const breakpoint of ["@media (max-width: 980px)", "@media (max-width: 620px)"]) {
  if (!css.includes(breakpoint)) throw new Error(`styles.css missing breakpoint: ${breakpoint}`);
}

for (const marker of ["npm test", "npm run validate", "npm run build", "upload-pages-artifact", "deploy-pages"]) {
  if (!workflow.includes(marker)) throw new Error(`Pages workflow missing marker: ${marker}`);
}

if (packageJson.scripts?.check !== "npm test && npm run validate && npm run build") {
  throw new Error("package.json check script drifted");
}

console.log(`site validation: PASS (${required.length} required files)`);
