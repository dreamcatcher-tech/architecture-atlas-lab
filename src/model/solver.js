import {
  CANDIDATES,
  CANDIDATE_COUNT,
  conflictViolations,
  formatCandidateId,
  hasGatewayPair,
  hostRootSemanticCost,
  labelForPolicy,
} from "./space.js";

export const CONSTRAINTS = Object.freeze({
  atomic_selector: Object.freeze({
    id: "atomic_selector",
    label: "Atomic selector",
    short: "One selected coordinate",
    reason: "Selection may not produce a mixed-manifest Core.",
    color: "#ff6b9a",
    test: (candidate) => candidate.policy.selector === "atomic",
  }),
  bounded_fallback: Object.freeze({
    id: "bounded_fallback",
    label: "Bounded fallback",
    short: "No rollback loop",
    reason: "Automatic fallback must be bounded or explicitly manual.",
    color: "#ff9f68",
    test: (candidate) => candidate.policy.fallback !== "unbounded_auto",
  }),
  whole_upgrade: Object.freeze({
    id: "whole_upgrade",
    label: "One upgrade fate",
    short: "No mixed live generation",
    reason: "The selected Core upgrades as one compatibility domain.",
    color: "#f6c85f",
    test: (candidate) => candidate.policy.upgrade === "whole_set",
  }),
  group_recovery: Object.freeze({
    id: "group_recovery",
    label: "One crash fate",
    short: "Restart the appliance",
    reason: "A Core-member failure converges through one recovery group.",
    color: "#9d8cff",
    test: (candidate) => candidate.policy.recovery === "group",
  }),
  strict_isolation: Object.freeze({
    id: "strict_isolation",
    label: "Strict role isolation",
    short: "Promote all risk edges",
    reason: "Every declared cross-role defense edge becomes a hard separation.",
    color: "#4ed6b8",
    test: (candidate) => conflictViolations(candidate.partition).length === 0,
  }),
});

export const ORDER_PRESETS = Object.freeze({
  explanatory: Object.freeze({
    id: "explanatory",
    label: "Explanatory",
    description: "Selection → rollback → upgrade → recovery → isolation",
    constraintIds: Object.freeze([
      "atomic_selector",
      "bounded_fallback",
      "whole_upgrade",
      "group_recovery",
      "strict_isolation",
    ]),
  }),
  pruning: Object.freeze({
    id: "pruning",
    label: "Pruning-first",
    description: "Highest marginal eliminators first",
    constraintIds: Object.freeze([
      "strict_isolation",
      "atomic_selector",
      "bounded_fallback",
      "whole_upgrade",
      "group_recovery",
    ]),
  }),
  reverse: Object.freeze({
    id: "reverse",
    label: "Reverse",
    description: "A deliberately inverted explanatory order",
    constraintIds: Object.freeze([
      "strict_isolation",
      "group_recovery",
      "whole_upgrade",
      "bounded_fallback",
      "atomic_selector",
    ]),
  }),
});

export const PROFILES = Object.freeze({
  ark_core: Object.freeze({
    id: "ark_core",
    label: "Ark Core",
    description: "One opaque Core task with explicit residual cross-role risk.",
    constraintIds: Object.freeze([
      "atomic_selector",
      "bounded_fallback",
      "whole_upgrade",
      "group_recovery",
    ]),
    objective: "ark_core",
  }),
  strict: Object.freeze({
    id: "strict",
    label: "Strict isolation",
    description: "Re-promote all nine cross-role defense edges.",
    constraintIds: Object.freeze([
      "atomic_selector",
      "bounded_fallback",
      "whole_upgrade",
      "group_recovery",
      "strict_isolation",
    ]),
    objective: "strict",
  }),
  availability: Object.freeze({
    id: "availability",
    label: "Availability sensitivity",
    description: "Leave recovery granularity open and price isolation first.",
    constraintIds: Object.freeze([
      "atomic_selector",
      "bounded_fallback",
      "whole_upgrade",
    ]),
    objective: "availability",
  }),
  minimal: Object.freeze({
    id: "minimal",
    label: "Minimum mechanism",
    description: "Prefer the smallest host-root semantic surface.",
    constraintIds: Object.freeze([
      "atomic_selector",
      "bounded_fallback",
      "whole_upgrade",
      "group_recovery",
    ]),
    objective: "minimal",
  }),
});

const preference = (actual, expected) => (actual === expected ? 0 : 1);
const order = (actual, values) => values.indexOf(actual);

export function scoreCandidate(candidate, profile = "ark_core") {
  const policy = candidate.policy;
  const exposure = conflictViolations(candidate.partition).length;
  const rootCost = hostRootSemanticCost(candidate.partition);
  const gatewaySplit = hasGatewayPair(candidate.partition) ? 0 : 1;

  const topologyProfiles = {
    ark_core: [rootCost, exposure, gatewaySplit],
    strict: [exposure, rootCost, gatewaySplit],
    minimal: [rootCost, gatewaySplit, exposure],
    availability: [exposure, rootCost, gatewaySplit],
  };

  const policyProfiles = {
    ark_core: [
      preference(policy.boot, "persistence_first"),
      preference(policy.writer, "persistence"),
      order(policy.fallback, ["bounded_lkg", "manual_only", "unbounded_auto"]),
      preference(policy.recovery, "group"),
      preference(policy.release, "child_scope"),
      order(policy.packaging, ["shared_image", "bundle_index", "separate_images"]),
    ],
    strict: [
      preference(policy.boot, "persistence_first"),
      preference(policy.writer, "persistence"),
      order(policy.fallback, ["bounded_lkg", "manual_only", "unbounded_auto"]),
      preference(policy.recovery, "group"),
      preference(policy.release, "child_scope"),
      order(policy.packaging, ["bundle_index", "separate_images", "shared_image"]),
    ],
    minimal: [
      preference(policy.boot, "gateway_first"),
      preference(policy.writer, "host_agent"),
      order(policy.fallback, ["manual_only", "bounded_lkg", "unbounded_auto"]),
      preference(policy.recovery, "group"),
      preference(policy.release, "child_scope"),
      order(policy.packaging, ["shared_image", "bundle_index", "separate_images"]),
    ],
    availability: [
      preference(policy.boot, "persistence_first"),
      preference(policy.writer, "persistence"),
      order(policy.fallback, ["bounded_lkg", "manual_only", "unbounded_auto"]),
      preference(policy.recovery, "member"),
      preference(policy.release, "child_scope"),
      order(policy.packaging, ["bundle_index", "separate_images", "shared_image"]),
    ],
  };

  return [
    ...(topologyProfiles[profile] ?? topologyProfiles.ark_core),
    ...(policyProfiles[profile] ?? policyProfiles.ark_core),
  ];
}

export function compareScores(left, right) {
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const delta = (left[index] ?? 0) - (right[index] ?? 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

export function bestCandidates(candidates, profile = "ark_core") {
  if (candidates.length === 0) return [];
  let bestScore = scoreCandidate(candidates[0], profile);
  let best = [candidates[0]];
  for (let index = 1; index < candidates.length; index += 1) {
    const score = scoreCandidate(candidates[index], profile);
    const comparison = compareScores(score, bestScore);
    if (comparison < 0) {
      bestScore = score;
      best = [candidates[index]];
    } else if (comparison === 0) {
      best.push(candidates[index]);
    }
  }
  return best;
}

export function resolveConstraintOrder(profileId = "ark_core", orderId = "explanatory") {
  const profile = PROFILES[profileId] ?? PROFILES.ark_core;
  const preset = ORDER_PRESETS[orderId] ?? ORDER_PRESETS.explanatory;
  const active = new Set(profile.constraintIds);
  return preset.constraintIds.filter((constraintId) => active.has(constraintId));
}

function makeStage({ index, id, label, short, kind, color, survivorMask, rejectedIds, beforeCount }) {
  const survivorCount = survivorMask.reduce((sum, value) => sum + value, 0);
  return Object.freeze({
    index,
    id,
    label,
    short,
    kind,
    color,
    survivorMask,
    survivorCount,
    rejectedIds: Object.freeze(rejectedIds),
    rejectedCount: rejectedIds.length,
    beforeCount,
  });
}

export function solveSpace({ profileId = "ark_core", orderId = "explanatory" } = {}) {
  const profile = PROFILES[profileId] ?? PROFILES.ark_core;
  const orderPreset = ORDER_PRESETS[orderId] ?? ORDER_PRESETS.explanatory;
  const constraintOrder = resolveConstraintOrder(profile.id, orderPreset.id);
  const eliminatedAt = new Int16Array(CANDIDATE_COUNT);
  eliminatedAt.fill(-1);
  const active = new Uint8Array(CANDIDATE_COUNT);
  active.fill(1);

  const stages = [makeStage({
    index: 0,
    id: "map",
    label: "Bounded map",
    short: "Every declared candidate",
    kind: "map",
    color: "#63e6ff",
    survivorMask: active.slice(),
    rejectedIds: [],
    beforeCount: CANDIDATE_COUNT,
  })];

  for (const constraintId of constraintOrder) {
    const constraint = CONSTRAINTS[constraintId];
    const stageIndex = stages.length;
    const rejectedIds = [];
    const beforeCount = stages.at(-1).survivorCount;

    for (const candidate of CANDIDATES) {
      if (active[candidate.id] && !constraint.test(candidate)) {
        active[candidate.id] = 0;
        eliminatedAt[candidate.id] = stageIndex;
        rejectedIds.push(candidate.id);
      }
    }

    stages.push(makeStage({
      index: stageIndex,
      id: constraint.id,
      label: constraint.label,
      short: constraint.short,
      kind: "constraint",
      color: constraint.color,
      survivorMask: active.slice(),
      rejectedIds,
      beforeCount,
    }));
  }

  const feasibleIds = [];
  for (const candidate of CANDIDATES) {
    if (active[candidate.id]) feasibleIds.push(candidate.id);
  }
  const feasibleCandidates = feasibleIds.map((id) => CANDIDATES[id]);
  const winners = bestCandidates(feasibleCandidates, profile.objective);
  const winnerIds = winners.map((candidate) => candidate.id);
  const winnerMask = new Uint8Array(CANDIDATE_COUNT);
  for (const id of winnerIds) winnerMask[id] = 1;

  const objectiveIndex = stages.length;
  const objectiveRejectedIds = feasibleIds.filter((id) => !winnerMask[id]);
  for (const id of objectiveRejectedIds) eliminatedAt[id] = objectiveIndex;

  stages.push(makeStage({
    index: objectiveIndex,
    id: "objective",
    label: "Objective selection",
    short: "Lexicographic incumbent",
    kind: "objective",
    color: "#ffe08a",
    survivorMask: winnerMask,
    rejectedIds: objectiveRejectedIds,
    beforeCount: feasibleIds.length,
  }));

  return Object.freeze({
    profile,
    orderPreset,
    constraintOrder: Object.freeze(constraintOrder),
    stages: Object.freeze(stages),
    eliminatedAt,
    feasibleIds: Object.freeze(feasibleIds),
    winnerIds: Object.freeze(winnerIds),
  });
}

export function candidateStatus(result, candidateId, stageIndex) {
  const boundedStage = Math.max(0, Math.min(stageIndex, result.stages.length - 1));
  const eliminationStage = result.eliminatedAt[candidateId];
  if (eliminationStage !== -1 && eliminationStage <= boundedStage) {
    return result.stages[eliminationStage].kind === "objective" ? "not-selected" : "eliminated";
  }
  return result.stages[boundedStage].kind === "objective" ? "winner" : "survivor";
}

export function candidateReceipt(result, candidateId, stageIndex = result.stages.length - 1) {
  const candidate = CANDIDATES[candidateId];
  if (!candidate) return null;
  const eliminationStageIndex = result.eliminatedAt[candidateId];
  const eliminationStage = eliminationStageIndex >= 0 ? result.stages[eliminationStageIndex] : null;
  return Object.freeze({
    id: candidate.id,
    displayId: formatCandidateId(candidate),
    topology: candidate.partition.key,
    chamberCount: candidate.partition.chamberCount,
    policy: Object.fromEntries(Object.entries(candidate.policy)
      .filter(([key]) => key !== "ordinal")
      .map(([key, value]) => [key, labelForPolicy(key, value)])),
    isolationConflicts: conflictViolations(candidate.partition).map(([left, right]) => `${left}↔${right}`),
    score: scoreCandidate(candidate, result.profile.objective),
    status: candidateStatus(result, candidateId, stageIndex),
    firstEliminator: eliminationStage?.kind === "constraint" ? eliminationStage.id : null,
    firstEliminatorLabel: eliminationStage?.kind === "constraint" ? eliminationStage.label : null,
    objectiveRejected: eliminationStage?.kind === "objective",
    survivesFeasibility: result.feasibleIds.includes(candidateId),
    selected: result.winnerIds.includes(candidateId),
  });
}
