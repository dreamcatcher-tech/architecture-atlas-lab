import test from "node:test";
import assert from "node:assert/strict";

import {
  CANDIDATES,
  CANDIDATE_COUNT,
  PARTITION_COUNT,
  POLICY_COUNT,
  candidateByCoordinate,
  conflictViolations,
  coordinateForCandidate,
  generatePartitions,
  generatePolicies,
} from "../src/model/space.js";
import {
  candidateReceipt,
  resolveConstraintOrder,
  solveSpace,
} from "../src/model/solver.js";

const counts = (result) => result.stages.map((stage) => stage.survivorCount);

test("the finite grammar enumerates every declared coordinate exactly once", () => {
  assert.equal(generatePartitions().length, 52);
  assert.equal(generatePolicies().length, 576);
  assert.equal(PARTITION_COUNT, 52);
  assert.equal(POLICY_COUNT, 576);
  assert.equal(CANDIDATE_COUNT, 29_952);
  assert.equal(CANDIDATES.length, 29_952);

  const seen = new Set();
  for (const candidate of CANDIDATES) {
    const { row, column } = coordinateForCandidate(candidate);
    assert.equal(candidateByCoordinate(row, column), candidate);
    seen.add(`${row}:${column}`);
  }
  assert.equal(seen.size, CANDIDATE_COUNT);
});

test("Ark Core stages preserve the hard-constraint/objective boundary", () => {
  const result = solveSpace({ profileId: "ark_core", orderId: "explanatory" });
  assert.deepEqual(counts(result), [29_952, 14_976, 9_984, 4_992, 2_496, 1]);
  assert.deepEqual(result.constraintOrder, [
    "atomic_selector",
    "bounded_fallback",
    "whole_upgrade",
    "group_recovery",
  ]);
  assert.equal(result.stages.at(-2).kind, "constraint");
  assert.equal(result.stages.at(-1).kind, "objective");
  assert.equal(result.feasibleIds.length, 2_496);
  assert.equal(result.winnerIds.length, 1);
});

test("strict isolation is an explicit sensitivity and not a hidden default", () => {
  const accepted = solveSpace({ profileId: "ark_core" });
  const strict = solveSpace({ profileId: "strict" });
  assert.deepEqual(counts(strict), [29_952, 14_976, 9_984, 4_992, 2_496, 96, 1]);

  const acceptedWinner = CANDIDATES[accepted.winnerIds[0]];
  const strictWinner = CANDIDATES[strict.winnerIds[0]];
  assert.equal(acceptedWinner.partition.chamberCount, 1);
  assert.equal(conflictViolations(acceptedWinner.partition).length, 9);
  assert.equal(strictWinner.partition.chamberCount, 4);
  assert.equal(conflictViolations(strictWinner.partition).length, 0);
});

test("pure constraint order changes marginal pruning but not the feasible endpoint", () => {
  const results = ["explanatory", "pruning", "reverse"].map((orderId) =>
    solveSpace({ profileId: "strict", orderId }),
  );
  const canonical = [...results[0].feasibleIds].sort((left, right) => left - right);
  for (const result of results.slice(1)) {
    assert.deepEqual([...result.feasibleIds].sort((left, right) => left - right), canonical);
  }
  assert.notDeepEqual(counts(results[0]).slice(0, -1), counts(results[1]).slice(0, -1));
  assert.deepEqual(resolveConstraintOrder("ark_core", "pruning"), [
    "atomic_selector",
    "bounded_fallback",
    "whole_upgrade",
    "group_recovery",
  ]);
});

test("candidate receipts retain the first eliminator and objective distinction", () => {
  const result = solveSpace({ profileId: "ark_core" });
  const selectorFailure = CANDIDATES.find((candidate) => candidate.policy.selector === "independent");
  const rejected = candidateReceipt(result, selectorFailure.id);
  assert.equal(rejected.firstEliminator, "atomic_selector");
  assert.equal(rejected.survivesFeasibility, false);
  assert.equal(rejected.objectiveRejected, false);

  const feasibleNotSelectedId = result.feasibleIds.find((id) => !result.winnerIds.includes(id));
  const feasibleNotSelected = candidateReceipt(result, feasibleNotSelectedId);
  assert.equal(feasibleNotSelected.firstEliminator, null);
  assert.equal(feasibleNotSelected.survivesFeasibility, true);
  assert.equal(feasibleNotSelected.objectiveRejected, true);
  assert.equal(feasibleNotSelected.selected, false);
});
