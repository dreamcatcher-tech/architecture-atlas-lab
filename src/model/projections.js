import {
  AXES,
  CANDIDATES,
  CANDIDATE_COUNT,
  PARTITION_COUNT,
  POLICY_COUNT,
  coordinateForCandidate,
  labelForPolicy,
} from "./space.js";

export const TOPOLOGY_GROUPS = Object.freeze([1, 2, 3, 4, 5].map((chamberCount) => Object.freeze({
  id: `topology-${chamberCount}`,
  chamberCount,
  label: `${chamberCount} Chamber${chamberCount === 1 ? "" : "s"}`,
})));

export const POLICY_BUCKETS = Object.freeze(AXES.packaging.flatMap((packaging) =>
  AXES.recovery.flatMap((recovery) =>
    AXES.upgrade.map((upgrade, index) => Object.freeze({
      id: `${packaging}:${recovery}:${upgrade}`,
      index: AXES.packaging.indexOf(packaging) * AXES.recovery.length * AXES.upgrade.length
        + AXES.recovery.indexOf(recovery) * AXES.upgrade.length
        + index,
      packaging,
      recovery,
      upgrade,
      label: `${labelForPolicy("packaging", packaging)} · ${labelForPolicy("recovery", recovery)} · ${labelForPolicy("upgrade", upgrade)}`,
      shortLabel: `${packaging.replace("_image", "").replace("_images", "")} / ${recovery} / ${upgrade.replace("_set", "")}`,
    })),
  ),
));

const bucketIndexById = new Map(POLICY_BUCKETS.map((bucket) => [bucket.id, bucket.index]));

export function policyBucketIndex(policy) {
  return bucketIndexById.get(`${policy.packaging}:${policy.recovery}:${policy.upgrade}`);
}

export function buildGridProjection() {
  return Object.freeze({
    rows: PARTITION_COUNT,
    columns: POLICY_COUNT,
    candidateCount: CANDIDATE_COUNT,
    coordinateForCandidate,
    candidateIdAt: (row, column) => row * POLICY_COUNT + column,
  });
}

export function buildLandscapeProjection(result, stageIndex) {
  const stage = result.stages[Math.max(0, Math.min(stageIndex, result.stages.length - 1))];
  const values = new Uint16Array(PARTITION_COUNT * POLICY_BUCKETS.length);
  let total = 0;
  let maximum = 0;

  for (const candidate of CANDIDATES) {
    if (!stage.survivorMask[candidate.id]) continue;
    const bucket = policyBucketIndex(candidate.policy);
    const offset = candidate.partition.ordinal * POLICY_BUCKETS.length + bucket;
    values[offset] += 1;
    total += 1;
    if (values[offset] > maximum) maximum = values[offset];
  }

  return Object.freeze({
    stageIndex: stage.index,
    partitionCount: PARTITION_COUNT,
    bucketCount: POLICY_BUCKETS.length,
    values,
    total,
    maximum,
    valueAt: (partitionIndex, bucketIndex) => values[partitionIndex * POLICY_BUCKETS.length + bucketIndex],
  });
}

export function buildConvergenceProjection(result) {
  const nodes = [];
  const links = [];

  const topologyCounts = new Map(TOPOLOGY_GROUPS.map((group) => [group.chamberCount, 0]));
  for (const candidate of CANDIDATES) {
    topologyCounts.set(candidate.partition.chamberCount, topologyCounts.get(candidate.partition.chamberCount) + 1);
  }

  for (const group of TOPOLOGY_GROUPS) {
    nodes.push({
      id: group.id,
      label: group.label,
      layer: 0,
      kind: "topology",
      count: topologyCounts.get(group.chamberCount),
      chamberCount: group.chamberCount,
      color: "#253542",
    });
  }

  for (let stageIndex = 1; stageIndex < result.stages.length; stageIndex += 1) {
    const stage = result.stages[stageIndex];
    const isObjective = stage.kind === "objective";
    nodes.push({
      id: `survive-${stageIndex}`,
      label: isObjective ? "Selected" : "Survives",
      subtitle: stage.label,
      layer: stageIndex,
      kind: isObjective ? "winner" : "survivor",
      count: stage.survivorCount,
      stageIndex,
      color: isObjective ? "#ffe08a" : "#63e6ff",
    });
    nodes.push({
      id: `reject-${stageIndex}`,
      label: isObjective ? "Feasible · not selected" : "Rejected",
      subtitle: stage.label,
      layer: stageIndex,
      kind: isObjective ? "not-selected" : "rejected",
      count: stage.rejectedCount,
      stageIndex,
      color: stage.color,
    });
  }

  const firstStage = result.stages[1];
  for (const group of TOPOLOGY_GROUPS) {
    let survive = 0;
    let reject = 0;
    for (const candidate of CANDIDATES) {
      if (candidate.partition.chamberCount !== group.chamberCount) continue;
      if (result.eliminatedAt[candidate.id] === 1) reject += 1;
      else survive += 1;
    }
    if (survive > 0) links.push({
      source: group.id,
      target: "survive-1",
      value: survive,
      kind: "survive",
      stageIndex: 1,
      topologyGroup: group.chamberCount,
      label: `${group.label} surviving ${firstStage.label}`,
    });
    if (reject > 0) links.push({
      source: group.id,
      target: "reject-1",
      value: reject,
      kind: "reject",
      stageIndex: 1,
      topologyGroup: group.chamberCount,
      label: `${group.label} rejected by ${firstStage.label}`,
    });
  }

  for (let stageIndex = 2; stageIndex < result.stages.length; stageIndex += 1) {
    const stage = result.stages[stageIndex];
    const isObjective = stage.kind === "objective";
    if (stage.survivorCount > 0) links.push({
      source: `survive-${stageIndex - 1}`,
      target: `survive-${stageIndex}`,
      value: stage.survivorCount,
      kind: isObjective ? "winner" : "survive",
      stageIndex,
      label: isObjective ? "Selected by objective" : `Survives ${stage.label}`,
    });
    if (stage.rejectedCount > 0) links.push({
      source: `survive-${stageIndex - 1}`,
      target: `reject-${stageIndex}`,
      value: stage.rejectedCount,
      kind: isObjective ? "not-selected" : "reject",
      stageIndex,
      label: isObjective ? "Feasible but not selected" : `Rejected by ${stage.label}`,
    });
  }

  return Object.freeze({
    nodes: Object.freeze(nodes),
    links: Object.freeze(links),
    layers: result.stages.length,
  });
}

export function candidateTraversesLink(result, candidate, link) {
  const eliminationStage = result.eliminatedAt[candidate.id];
  if (link.stageIndex === 1 && link.topologyGroup !== candidate.partition.chamberCount) return false;
  if (link.kind === "reject" || link.kind === "not-selected") return eliminationStage === link.stageIndex;
  if (link.kind === "winner") return result.winnerIds.includes(candidate.id);
  return eliminationStage === -1 || eliminationStage > link.stageIndex;
}

export function assertProjectionConservation(result) {
  for (let stageIndex = 1; stageIndex < result.stages.length; stageIndex += 1) {
    const previous = result.stages[stageIndex - 1];
    const current = result.stages[stageIndex];
    if (current.survivorCount + current.rejectedCount !== previous.survivorCount) {
      throw new Error(`Flow conservation failed at ${current.id}`);
    }
    const landscape = buildLandscapeProjection(result, stageIndex);
    if (landscape.total !== current.survivorCount) {
      throw new Error(`Landscape reconciliation failed at ${current.id}`);
    }
  }
  return true;
}
