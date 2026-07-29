import { select } from "d3";
import { sankey, sankeyLinkHorizontal } from "d3-sankey";

import { CANDIDATES, formatCandidateId } from "../model/space.js";
import {
  buildConvergenceProjection,
  candidateTraversesLink,
} from "../model/projections.js";

function flowColor(link, result) {
  if (link.kind === "winner") return "#ffe08a";
  if (link.kind === "not-selected") return "#725f8f";
  if (link.kind === "reject") return result.stages[link.stageIndex].color;
  return "#63e6ff";
}

export class DagView {
  constructor(svg, { onHover, onLeave, onStageSelect } = {}) {
    this.svg = svg;
    this.onHover = onHover;
    this.onLeave = onLeave;
    this.onStageSelect = onStageSelect;
    this.result = null;
    this.stageIndex = 0;
    this.pinnedId = null;

    this.svg.setAttribute("role", "img");
    this.svg.setAttribute(
      "aria-label",
      "Constraint convergence DAG. Candidate families flow through survivor nodes and peel into constraint-specific rejection sinks.",
    );
    this.resizeObserver = new ResizeObserver(() => this.render());
    this.resizeObserver.observe(svg.parentElement);
  }

  setData(result, stageIndex, pinnedId) {
    this.result = result;
    this.stageIndex = Math.max(0, Math.min(stageIndex, result.stages.length - 1));
    this.pinnedId = pinnedId;
    this.svg.setAttribute(
      "aria-label",
      `Constraint convergence DAG at ${result.stages[this.stageIndex].label}, with ${result.stages[this.stageIndex].survivorCount.toLocaleString()} survivors.`,
    );
    this.render();
  }

  render() {
    if (!this.result) return;
    const bounds = this.svg.parentElement.getBoundingClientRect();
    const width = Math.max(620, Math.floor(bounds.width));
    const height = Math.max(400, Math.floor(bounds.height));
    this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    this.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    const projection = buildConvergenceProjection(this.result);
    const graph = {
      nodes: projection.nodes.map((node) => ({ ...node })),
      links: projection.links.map((link) => ({ ...link })),
    };

    const layout = sankey()
      .nodeId((node) => node.id)
      .nodeWidth(15)
      .nodePadding(18)
      .nodeAlign((node) => node.layer)
      .nodeSort((left, right) => {
        const rank = { survivor: 0, winner: 0, topology: 1, rejected: 2, "not-selected": 2 };
        return (rank[left.kind] ?? 1) - (rank[right.kind] ?? 1);
      })
      .extent([[128, 64], [width - 54, height - 44]])
      .iterations(48);

    layout(graph);
    const root = select(this.svg);
    root.selectAll("*").remove();

    const definitions = root.append("defs");
    const glow = definitions.append("filter")
      .attr("id", "pinned-flow-glow")
      .attr("x", "-40%")
      .attr("y", "-40%")
      .attr("width", "180%")
      .attr("height", "180%");
    glow.append("feGaussianBlur").attr("stdDeviation", 2.4).attr("result", "blur");
    const merge = glow.append("feMerge");
    merge.append("feMergeNode").attr("in", "blur");
    merge.append("feMergeNode").attr("in", "SourceGraphic");

    const pinnedCandidate = this.pinnedId === null ? null : CANDIDATES[this.pinnedId];
    const activeStage = this.stageIndex;

    root.append("g")
      .attr("class", "dag-links")
      .selectAll("path")
      .data(graph.links)
      .join("path")
      .attr("d", sankeyLinkHorizontal())
      .attr("fill", "none")
      .attr("stroke", (link) => flowColor(link, this.result))
      .attr("stroke-width", (link) => Math.max(1, link.width))
      .attr("stroke-opacity", (link) => {
        const reached = link.stageIndex <= activeStage;
        const pinned = pinnedCandidate && candidateTraversesLink(this.result, pinnedCandidate, link);
        if (pinned) return reached ? 0.98 : 0.42;
        return reached ? (link.kind === "survive" || link.kind === "winner" ? 0.52 : 0.62) : 0.08;
      })
      .attr("filter", (link) => pinnedCandidate && candidateTraversesLink(this.result, pinnedCandidate, link)
        ? "url(#pinned-flow-glow)"
        : null)
      .style("cursor", "default")
      .on("pointerenter", (event, link) => {
        this.onHover?.({
          type: "flow",
          title: link.label,
          count: link.value,
          stageIndex: link.stageIndex,
          pinned: pinnedCandidate ? formatCandidateId(pinnedCandidate) : null,
        }, { x: event.clientX, y: event.clientY });
      })
      .on("pointerleave", () => this.onLeave?.());

    const nodes = root.append("g")
      .attr("class", "dag-nodes")
      .selectAll("g")
      .data(graph.nodes)
      .join("g")
      .attr("transform", (node) => `translate(${node.x0},${node.y0})`)
      .style("cursor", (node) => node.stageIndex ? "pointer" : "default")
      .on("pointerenter", (event, node) => {
        this.onHover?.({
          type: "node",
          title: node.label,
          subtitle: node.subtitle,
          count: node.count,
          stageIndex: node.stageIndex ?? 0,
          kind: node.kind,
        }, { x: event.clientX, y: event.clientY });
      })
      .on("pointerleave", () => this.onLeave?.())
      .on("click", (_, node) => {
        if (Number.isInteger(node.stageIndex)) this.onStageSelect?.(node.stageIndex);
      });

    nodes.append("rect")
      .attr("width", (node) => Math.max(1, node.x1 - node.x0))
      .attr("height", (node) => Math.max(2, node.y1 - node.y0))
      .attr("rx", 3)
      .attr("fill", (node) => node.color)
      .attr("fill-opacity", (node) => node.layer <= activeStage ? 0.95 : 0.2)
      .attr("stroke", (node) => node.layer === activeStage ? "#ffffff" : "rgba(255,255,255,.18)")
      .attr("stroke-width", (node) => node.layer === activeStage ? 1.5 : 0.6);

    nodes.append("text")
      .attr("class", "dag-node-label")
      .attr("x", (node) => node.kind === "topology" ? -9 : 24)
      .attr("y", (node) => Math.max(10, (node.y1 - node.y0) / 2 - 2))
      .attr("text-anchor", (node) => node.kind === "topology" ? "end" : "start")
      .attr("fill", (node) => node.layer <= activeStage ? "#eaf9ff" : "#71808a")
      .text((node) => node.label);

    nodes.append("text")
      .attr("class", "dag-node-count")
      .attr("x", (node) => node.kind === "topology" ? -9 : 24)
      .attr("y", (node) => Math.max(22, (node.y1 - node.y0) / 2 + 13))
      .attr("text-anchor", (node) => node.kind === "topology" ? "end" : "start")
      .attr("fill", (node) => node.layer <= activeStage ? "#8ea5b3" : "#53606a")
      .text((node) => node.count.toLocaleString());

    const layerX = new Map();
    for (const node of graph.nodes) {
      if (!layerX.has(node.layer)) layerX.set(node.layer, (node.x0 + node.x1) / 2);
    }

    const headers = [{ index: 0, label: "Topology families", short: "52 partitions" }]
      .concat(this.result.stages.slice(1).map((stage) => ({
        index: stage.index,
        label: stage.label,
        short: stage.short,
      })));

    const headerGroups = root.append("g")
      .attr("class", "dag-headers")
      .selectAll("g")
      .data(headers)
      .join("g")
      .attr("transform", (header) => `translate(${layerX.get(header.index) ?? 0},18)`)
      .style("cursor", (header) => header.index > 0 ? "pointer" : "default")
      .on("click", (_, header) => this.onStageSelect?.(header.index));

    headerGroups.append("text")
      .attr("text-anchor", "middle")
      .attr("fill", (header) => header.index === activeStage ? "#ffffff" : "#8ea5b3")
      .attr("class", "dag-header-label")
      .text((header) => header.label);

    headerGroups.append("text")
      .attr("y", 16)
      .attr("text-anchor", "middle")
      .attr("fill", "#536b79")
      .attr("class", "dag-header-short")
      .text((header) => header.short);

    root.append("text")
      .attr("x", width - 14)
      .attr("y", height - 12)
      .attr("text-anchor", "end")
      .attr("fill", "#526570")
      .attr("class", "dag-footnote")
      .text("Ribbon width = exact candidate count · merging is a projection, not identity loss");
  }

  destroy() {
    this.resizeObserver.disconnect();
  }
}
