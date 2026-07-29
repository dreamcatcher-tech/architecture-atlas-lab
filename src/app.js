import {
  CANDIDATES,
  CANDIDATE_COUNT,
  PARTITION_COUNT,
  POLICY_COUNT,
  formatCandidateId,
} from "./model/space.js";
import {
  CONSTRAINTS,
  ORDER_PRESETS,
  PROFILES,
  candidateReceipt,
  solveSpace,
} from "./model/solver.js";
import { GridView } from "./views/grid-view.js";
import { DagView } from "./views/dag-view.js";
import { LandscapeView } from "./views/landscape-view.js";

const $ = (selector) => document.querySelector(selector);
const formatNumber = (value) => value.toLocaleString("en-NZ");
const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

const elements = {
  profileSelect: $("#profileSelect"),
  orderSelect: $("#orderSelect"),
  speedSelect: $("#speedSelect"),
  profileDescription: $("#profileDescription"),
  orderProof: $("#orderProof"),
  resetButton: $("#resetButton"),
  previousButton: $("#previousButton"),
  playButton: $("#playButton"),
  nextButton: $("#nextButton"),
  stageTrack: $("#stageTrack"),
  metricTotal: $("#metricTotal"),
  metricSurvivors: $("#metricSurvivors"),
  metricStage: $("#metricStage"),
  metricRemoved: $("#metricRemoved"),
  metricMarginal: $("#metricMarginal"),
  metricReduction: $("#metricReduction"),
  metricBoundary: $("#metricBoundary"),
  inspectorTitle: $("#inspectorTitle"),
  inspectorBody: $("#inspectorBody"),
  inspectorCoordinate: $("#inspectorCoordinate"),
  clearPinButton: $("#clearPinButton"),
  tooltip: $("#atlasTooltip"),
  liveStatus: $("#liveStatus"),
  resetGridButton: $("#resetGridButton"),
  resetLandscapeButton: $("#resetLandscapeButton"),
};

const params = new URLSearchParams(window.location.search);
const initialProfile = PROFILES[params.get("profile")] ? params.get("profile") : "ark_core";
const initialOrder = ORDER_PRESETS[params.get("order")] ? params.get("order") : "explanatory";
const initialView = ["grid", "dag", "landscape"].includes(params.get("view")) ? params.get("view") : "grid";
const requestedCandidate = Number.parseInt(params.get("candidate"), 10);

const state = {
  profileId: initialProfile,
  orderId: initialOrder,
  viewId: initialView,
  stageIndex: 0,
  pinnedId: Number.isInteger(requestedCandidate) && requestedCandidate >= 0 && requestedCandidate < CANDIDATE_COUNT
    ? requestedCandidate
    : null,
  playing: false,
  playTimer: null,
  result: null,
  lastHoveredId: null,
};

for (const profile of Object.values(PROFILES)) {
  const option = document.createElement("option");
  option.value = profile.id;
  option.textContent = profile.label;
  elements.profileSelect.append(option);
}
for (const preset of Object.values(ORDER_PRESETS)) {
  const option = document.createElement("option");
  option.value = preset.id;
  option.textContent = preset.label;
  elements.orderSelect.append(option);
}
elements.profileSelect.value = state.profileId;
elements.orderSelect.value = state.orderId;

const gridView = new GridView($("#candidateMap"), {
  onHover: (candidateId, position) => handleCandidateHover(candidateId, position),
  onLeave: () => handleHoverLeave(),
  onPin: (candidateId) => pinCandidate(candidateId),
});
const dagView = new DagView($("#convergenceGraph"), {
  onHover: (detail, position) => handleAggregateHover(detail, position),
  onLeave: () => handleHoverLeave(),
  onStageSelect: (stageIndex) => {
    stopPlayback();
    setStage(stageIndex);
  },
});
const landscapeView = new LandscapeView($("#landscapeHost"), {
  onHover: (detail, position) => handleAggregateHover(detail, position),
  onLeave: () => handleHoverLeave(),
});

function feasibleSetsEqual(left, right) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

const orderProofCache = new Map();
function computeOrderProof(profileId) {
  if (orderProofCache.has(profileId)) return orderProofCache.get(profileId);
  const results = Object.keys(ORDER_PRESETS).map((orderId) => solveSpace({ profileId, orderId }));
  const stable = results.slice(1).every((result) => feasibleSetsEqual(results[0].feasibleIds, result.feasibleIds));
  const proof = {
    stable,
    count: results[0].feasibleIds.length,
    orders: results.length,
  };
  orderProofCache.set(profileId, proof);
  return proof;
}

function scheduleOrderProof() {
  elements.orderProof.textContent = "Checking pure-filter order invariance…";
  const run = () => {
    const proof = computeOrderProof(state.profileId);
    elements.orderProof.textContent = proof.stable
      ? `✓ ${formatNumber(proof.count)} feasible candidates are identical across ${proof.orders} orders`
      : "⚠ Reordering changed the feasible endpoint; inspect hidden stateful semantics";
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 700 });
  else window.setTimeout(run, 20);
}

function rebuildResult({ preserveStage = false } = {}) {
  stopPlayback();
  state.result = solveSpace({ profileId: state.profileId, orderId: state.orderId });
  const requestedStage = Number.parseInt(params.get("stage"), 10);
  if (!preserveStage) {
    state.stageIndex = Number.isInteger(requestedStage)
      ? Math.max(0, Math.min(requestedStage, state.result.stages.length - 1))
      : 0;
    params.delete("stage");
  } else {
    state.stageIndex = Math.min(state.stageIndex, state.result.stages.length - 1);
  }
  renderStageTrack();
  updateAll({ animate: false });
  scheduleOrderProof();
}

function renderStageTrack() {
  elements.stageTrack.replaceChildren();
  elements.stageTrack.style.setProperty("--stage-count", state.result.stages.length);
  for (const stage of state.result.stages) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "stage-button";
    button.style.setProperty("--stage-color", stage.color);
    button.dataset.stage = String(stage.index);
    button.setAttribute("aria-label", `${stage.label}: ${formatNumber(stage.survivorCount)} survivors, ${formatNumber(stage.rejectedCount)} removed`);
    button.innerHTML = `
      <span>${String(stage.index).padStart(2, "0")} · ${escapeHtml(stage.kind === "objective" ? "objective" : stage.kind)}</span>
      <strong>${formatNumber(stage.survivorCount)}</strong>
      <small>${stage.index === 0 ? "bounded candidates" : `−${formatNumber(stage.rejectedCount)} · ${escapeHtml(stage.label)}`}</small>
    `;
    button.addEventListener("click", () => {
      stopPlayback();
      setStage(stage.index);
    });
    elements.stageTrack.append(button);
  }
}

function updateStageTrack() {
  for (const button of elements.stageTrack.querySelectorAll(".stage-button")) {
    const index = Number.parseInt(button.dataset.stage, 10);
    button.classList.toggle("is-active", index === state.stageIndex);
    button.classList.toggle("is-past", index < state.stageIndex);
    button.setAttribute("aria-current", index === state.stageIndex ? "step" : "false");
  }
  const active = elements.stageTrack.querySelector(`[data-stage="${state.stageIndex}"]`);
  if (active && window.innerWidth <= 620) active.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
}

function updateMetrics() {
  const stage = state.result.stages[state.stageIndex];
  const reduction = (1 - stage.survivorCount / CANDIDATE_COUNT) * 100;
  const reductionText = reduction >= 99.9 ? `${reduction.toFixed(3)}%` : `${reduction.toFixed(1)}%`;
  elements.metricTotal.textContent = formatNumber(CANDIDATE_COUNT);
  elements.metricSurvivors.textContent = formatNumber(stage.survivorCount);
  elements.metricStage.textContent = stage.short;
  elements.metricRemoved.textContent = formatNumber(stage.rejectedCount);
  elements.metricMarginal.textContent = `Marginal pruning Δ = ${formatNumber(stage.rejectedCount)}`;
  elements.metricReduction.textContent = reductionText;
  elements.metricBoundary.textContent = stage.kind === "objective"
    ? "Objective rejection ≠ infeasibility"
    : stage.kind === "constraint" ? "Hard-constraint prefix" : "No constraints applied";
  elements.profileDescription.textContent = state.result.profile.description;
  elements.liveStatus.textContent = `${stage.label}. ${formatNumber(stage.survivorCount)} candidates survive; ${formatNumber(stage.rejectedCount)} removed by this layer.`;
  elements.previousButton.disabled = state.stageIndex === 0;
  elements.nextButton.disabled = state.stageIndex === state.result.stages.length - 1;
}

function updateAll({ animate = true } = {}) {
  updateMetrics();
  updateStageTrack();
  gridView.setData(state.result, state.stageIndex, state.pinnedId, { animate });
  dagView.setData(state.result, state.stageIndex, state.pinnedId);
  landscapeView.setData(state.result, state.stageIndex);
  renderInspector();
  updateUrl();
}

function setStage(stageIndex, { animate = true } = {}) {
  const bounded = Math.max(0, Math.min(stageIndex, state.result.stages.length - 1));
  if (bounded === state.stageIndex) return;
  state.stageIndex = bounded;
  updateAll({ animate });
}

function setView(viewId) {
  if (!["grid", "dag", "landscape"].includes(viewId)) return;
  state.viewId = viewId;
  for (const tab of document.querySelectorAll("[data-view]")) {
    const selected = tab.dataset.view === viewId;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== viewId;
  }
  updateUrl();
  requestAnimationFrame(() => {
    if (viewId === "grid") gridView.resize();
    if (viewId === "dag") dagView.render();
    if (viewId === "landscape") landscapeView.resize();
  });
}

function startPlayback() {
  if (state.playing) {
    stopPlayback();
    return;
  }
  if (state.stageIndex >= state.result.stages.length - 1) {
    state.stageIndex = 0;
    updateAll({ animate: false });
  }
  state.playing = true;
  elements.playButton.classList.add("is-playing");
  elements.playButton.innerHTML = '<span aria-hidden="true">Ⅱ</span> Pause';
  scheduleNextPlayback(260);
}

function scheduleNextPlayback(delay = Number(elements.speedSelect.value)) {
  window.clearTimeout(state.playTimer);
  state.playTimer = window.setTimeout(() => {
    if (!state.playing) return;
    if (state.stageIndex >= state.result.stages.length - 1) {
      stopPlayback();
      return;
    }
    setStage(state.stageIndex + 1, { animate: true });
    scheduleNextPlayback();
  }, delay);
}

function stopPlayback() {
  state.playing = false;
  window.clearTimeout(state.playTimer);
  state.playTimer = null;
  elements.playButton.classList.remove("is-playing");
  elements.playButton.innerHTML = '<span aria-hidden="true">▶</span> Run solver';
}

function pinCandidate(candidateId) {
  state.pinnedId = candidateId;
  state.lastHoveredId = null;
  elements.clearPinButton.hidden = false;
  gridView.setPinned(candidateId);
  dagView.setData(state.result, state.stageIndex, state.pinnedId);
  renderInspector();
  updateUrl();
}

function clearPin() {
  state.pinnedId = null;
  elements.clearPinButton.hidden = true;
  gridView.setPinned(null);
  dagView.setData(state.result, state.stageIndex, null);
  renderInspector();
  updateUrl();
}

function statusForReceipt(receipt) {
  const eliminationIndex = state.result.eliminatedAt[receipt.id];
  const reached = eliminationIndex !== -1 && eliminationIndex <= state.stageIndex;
  if (receipt.selected && state.result.stages[state.stageIndex].kind === "objective") {
    return { label: "Selected incumbent", color: "#ffe08a", detail: "Lexicographic objective winner" };
  }
  if (reached && receipt.objectiveRejected) {
    return { label: "Feasible · not selected", color: "#725f8f", detail: "Objective rejection is not infeasibility" };
  }
  if (reached && receipt.firstEliminatorLabel) {
    return { label: `Eliminated · ${receipt.firstEliminatorLabel}`, color: state.result.stages[eliminationIndex].color, detail: "First eliminator in this evaluation order" };
  }
  return { label: "Survives current prefix", color: "#63e6ff", detail: "Later layers have not yet been applied" };
}

function renderCandidateInspector(candidateId) {
  const receipt = candidateReceipt(state.result, candidateId, state.stageIndex);
  const candidate = CANDIDATES[candidateId];
  const status = statusForReceipt(receipt);
  const rows = Object.entries(receipt.policy).map(([axis, value]) => `
    <div class="receipt-row"><span>${escapeHtml(axis)}</span><strong>${escapeHtml(value)}</strong></div>
  `).join("");
  elements.inspectorTitle.textContent = "Candidate receipt";
  elements.inspectorBody.innerHTML = `
    <div class="inspector-hero">
      <span class="receipt-id">${escapeHtml(receipt.displayId)}</span>
      <h3>${escapeHtml(receipt.chamberCount)} Chamber${receipt.chamberCount === 1 ? "" : "s"}</h3>
      <p>${escapeHtml(receipt.topology)}</p>
    </div>
    <div class="status-line" style="--status-color:${status.color}"><i></i><span><strong>${escapeHtml(status.label)}</strong><br>${escapeHtml(status.detail)}</span></div>
    <div class="receipt-grid">${rows}</div>
    <div class="status-line" style="--status-color:#9d8cff"><i></i><span>${receipt.isolationConflicts.length} inherited isolation edge${receipt.isolationConflicts.length === 1 ? "" : "s"}: ${escapeHtml(receipt.isolationConflicts.join(", ") || "none")}</span></div>
    <code class="score-vector">score [${receipt.score.join(", ")}] · profile ${escapeHtml(state.result.profile.objective)}</code>
  `;
  const row = candidate.partition.ordinal + 1;
  const column = candidate.policy.ordinal + 1;
  elements.inspectorCoordinate.textContent = `row ${row}/${PARTITION_COUNT} · col ${column}/${POLICY_COUNT}`;
  elements.clearPinButton.hidden = state.pinnedId === null;
}

function renderStageInspector() {
  const stage = state.result.stages[state.stageIndex];
  const previous = state.stageIndex > 0 ? state.result.stages[state.stageIndex - 1] : null;
  const reason = stage.kind === "constraint" ? CONSTRAINTS[stage.id]?.reason : null;
  elements.inspectorTitle.textContent = "Stage inspector";
  elements.inspectorBody.innerHTML = `
    <div class="inspector-hero">
      <span class="receipt-id">LAYER ${String(stage.index).padStart(2, "0")} · ${escapeHtml(stage.kind)}</span>
      <h3>${escapeHtml(stage.label)}</h3>
      <p>${escapeHtml(reason ?? (stage.kind === "objective"
        ? "Ranks feasible candidates lexicographically; this is preference, not a hard constraint."
        : "The complete declared candidate universe before filtering."))}</p>
    </div>
    <div class="receipt-grid">
      <div class="receipt-row"><span>entered</span><strong>${formatNumber(stage.beforeCount)}</strong></div>
      <div class="receipt-row"><span>removed</span><strong>${formatNumber(stage.rejectedCount)}</strong></div>
      <div class="receipt-row"><span>survives</span><strong>${formatNumber(stage.survivorCount)}</strong></div>
      <div class="receipt-row"><span>retention</span><strong>${(stage.survivorCount / stage.beforeCount * 100).toFixed(stage.survivorCount < 100 ? 2 : 1)}%</strong></div>
      <div class="receipt-row"><span>previous</span><strong>${previous ? escapeHtml(previous.label) : "none"}</strong></div>
    </div>
    <div class="empty-inspector">
      <div><strong>Inspect the evidence</strong><p>Hover any cell, ribbon, node, or 3D column. Click a 2D cell to pin its exact path through every view.</p></div>
    </div>
  `;
  elements.inspectorCoordinate.textContent = "No candidate pinned";
  elements.clearPinButton.hidden = true;
}

function renderAggregateInspector(detail) {
  elements.inspectorTitle.textContent = detail.type === "landscape" ? "Density receipt" : "Flow receipt";
  const rows = [
    ["count", formatNumber(detail.count ?? 0)],
    ["layer", state.result.stages[detail.stageIndex ?? 0]?.label ?? "Topology input"],
  ];
  if (detail.topology) rows.push(["topology", detail.topology]);
  if (detail.bucket) rows.push(["policy bucket", detail.bucket]);
  if (detail.kind) rows.push(["node kind", detail.kind]);
  elements.inspectorBody.innerHTML = `
    <div class="inspector-hero">
      <span class="receipt-id">AGGREGATE PROJECTION</span>
      <h3>${escapeHtml(detail.title)}</h3>
      ${detail.subtitle ? `<p>${escapeHtml(detail.subtitle)}</p>` : ""}
    </div>
    <div class="receipt-grid">
      ${rows.map(([label, value]) => `<div class="receipt-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("")}
    </div>
    <div class="status-line" style="--status-color:#63e6ff"><i></i><span>This aggregate is reconciled to stable candidate identities in the exact 2D map.</span></div>
  `;
  elements.inspectorCoordinate.textContent = "aggregate · exact count";
}

function renderInspector() {
  if (state.pinnedId !== null) renderCandidateInspector(state.pinnedId);
  else renderStageInspector();
}

function handleCandidateHover(candidateId, position) {
  const receipt = candidateReceipt(state.result, candidateId, state.stageIndex);
  const status = statusForReceipt(receipt);
  showTooltip(
    receipt.displayId,
    `${receipt.chamberCount} Chamber${receipt.chamberCount === 1 ? "" : "s"} · ${status.label}`,
    position,
  );
  if (state.pinnedId === null && state.lastHoveredId !== candidateId) {
    state.lastHoveredId = candidateId;
    renderCandidateInspector(candidateId);
  }
}

function handleAggregateHover(detail, position) {
  state.lastHoveredId = null;
  showTooltip(detail.title, `${formatNumber(detail.count ?? 0)} candidates${detail.bucket ? ` · ${detail.bucket}` : ""}`, position);
  if (state.pinnedId === null) renderAggregateInspector(detail);
}

function handleHoverLeave() {
  hideTooltip();
  state.lastHoveredId = null;
  if (state.pinnedId === null) renderStageInspector();
}

function showTooltip(title, detail, position) {
  elements.tooltip.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span>`;
  elements.tooltip.setAttribute("aria-hidden", "false");
  elements.tooltip.classList.add("is-visible");
  const bounds = elements.tooltip.getBoundingClientRect();
  const x = Math.min(window.innerWidth - bounds.width - 10, position.x + 14);
  const y = Math.min(window.innerHeight - bounds.height - 10, position.y + 14);
  elements.tooltip.style.left = `${Math.max(10, x)}px`;
  elements.tooltip.style.top = `${Math.max(10, y)}px`;
}

function hideTooltip() {
  elements.tooltip.classList.remove("is-visible");
  elements.tooltip.setAttribute("aria-hidden", "true");
}

function updateUrl() {
  const url = new URL(window.location.href);
  url.searchParams.set("profile", state.profileId);
  url.searchParams.set("order", state.orderId);
  url.searchParams.set("stage", String(state.stageIndex));
  url.searchParams.set("view", state.viewId);
  if (state.pinnedId === null) url.searchParams.delete("candidate");
  else url.searchParams.set("candidate", String(state.pinnedId));
  history.replaceState(null, "", url);
}

elements.profileSelect.addEventListener("change", () => {
  state.profileId = elements.profileSelect.value;
  state.stageIndex = 0;
  rebuildResult({ preserveStage: true });
});
elements.orderSelect.addEventListener("change", () => {
  state.orderId = elements.orderSelect.value;
  state.stageIndex = 0;
  rebuildResult({ preserveStage: true });
});
elements.resetButton.addEventListener("click", () => {
  stopPlayback();
  setStage(0);
});
elements.previousButton.addEventListener("click", () => {
  stopPlayback();
  setStage(state.stageIndex - 1);
});
elements.nextButton.addEventListener("click", () => {
  stopPlayback();
  setStage(state.stageIndex + 1);
});
elements.playButton.addEventListener("click", startPlayback);
elements.speedSelect.addEventListener("change", () => {
  if (state.playing) scheduleNextPlayback(80);
});
elements.clearPinButton.addEventListener("click", clearPin);
elements.resetGridButton.addEventListener("click", () => gridView.resetView());
elements.resetLandscapeButton.addEventListener("click", () => {
  landscapeView.resetCamera();
  landscapeView.controls?.target.set(0, 2.2, 0);
  landscapeView.controls?.update();
});

for (const tab of document.querySelectorAll("[data-view]")) {
  tab.addEventListener("click", () => setView(tab.dataset.view));
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const ids = ["grid", "dag", "landscape"];
    let index = ids.indexOf(state.viewId);
    if (event.key === "ArrowLeft") index = (index + ids.length - 1) % ids.length;
    if (event.key === "ArrowRight") index = (index + 1) % ids.length;
    if (event.key === "Home") index = 0;
    if (event.key === "End") index = ids.length - 1;
    setView(ids[index]);
    document.querySelector(`[data-view="${ids[index]}"]`)?.focus();
  });
}

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.target.matches("button, select, input, textarea, a")) return;
  event.preventDefault();
  startPlayback();
});

window.__ATLAS__ = Object.freeze({
  getState: () => ({
    profileId: state.profileId,
    orderId: state.orderId,
    viewId: state.viewId,
    stageIndex: state.stageIndex,
    pinnedId: state.pinnedId,
    counts: state.result?.stages.map((stage) => stage.survivorCount) ?? [],
  }),
  setStage: (stageIndex) => setStage(stageIndex, { animate: false }),
  setView,
  setProfile: (profileId) => {
    if (!PROFILES[profileId]) throw new Error(`Unknown profile: ${profileId}`);
    state.profileId = profileId;
    elements.profileSelect.value = profileId;
    state.stageIndex = 0;
    rebuildResult({ preserveStage: true });
  },
  pinCandidate,
  clearPin,
  landscapeDiagnostics: () => landscapeView.getDiagnostics(),
});

rebuildResult();
setView(state.viewId);
