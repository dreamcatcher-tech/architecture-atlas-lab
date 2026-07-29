import test from "node:test";
import assert from "node:assert/strict";

import {
  CANDIDATES,
  CANDIDATE_COUNT,
  PARTITION_COUNT,
  POLICY_COUNT,
} from "../src/model/space.js";
import { solveSpace } from "../src/model/solver.js";
import {
  POLICY_BUCKETS,
  assertProjectionConservation,
  buildConvergenceProjection,
  buildGridProjection,
  buildLandscapeProjection,
} from "../src/model/projections.js";

test("the exact grid is a bijection over all bounded candidates", () => {
  const grid = buildGridProjection();
  assert.equal(grid.rows, PARTITION_COUNT);
  assert.equal(grid.columns, POLICY_COUNT);
  assert.equal(grid.rows * grid.columns, CANDIDATE_COUNT);
  const ids = new Set();
  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      ids.add(grid.candidateIdAt(row, column));
    }
  }
  assert.equal(ids.size, CANDIDATE_COUNT);
  assert.equal(Math.min(...ids), 0);
  assert.equal(Math.max(...ids), CANDIDATE_COUNT - 1);
});

test("every landscape stage reconciles exactly to the survivor mask", () => {
  const result = solveSpace({ profileId: "strict", orderId: "pruning" });
  for (const stage of result.stages) {
    const landscape = buildLandscapeProjection(result, stage.index);
    assert.equal(landscape.total, stage.survivorCount);
    assert.equal(
      landscape.values.reduce((sum, value) => sum + value, 0),
      stage.survivorCount,
    );
    assert.equal(landscape.values.length, PARTITION_COUNT * POLICY_BUCKETS.length);
  }
  assert.equal(assertProjectionConservation(result), true);
});

test("the convergence DAG conserves candidate mass at each split", () => {
  const result = solveSpace({ profileId: "ark_core", orderId: "explanatory" });
  const graph = buildConvergenceProjection(result);

  const firstLayer = graph.nodes.filter((node) => node.layer === 0);
  assert.equal(firstLayer.reduce((sum, node) => sum + node.count, 0), CANDIDATE_COUNT);

  for (let stageIndex = 1; stageIndex < result.stages.length; stageIndex += 1) {
    const incoming = graph.links
      .filter((link) => link.stageIndex === stageIndex)
      .reduce((sum, link) => sum + link.value, 0);
    assert.equal(incoming, result.stages[stageIndex - 1].survivorCount);
    const stage = result.stages[stageIndex];
    assert.equal(stage.survivorCount + stage.rejectedCount, incoming);
  }
});

test("the aggregate bucket projection never invents candidates", () => {
  const result = solveSpace({ profileId: "availability" });
  const stage = result.stages.at(-2);
  const landscape = buildLandscapeProjection(result, stage.index);
  for (let partitionIndex = 0; partitionIndex < PARTITION_COUNT; partitionIndex += 1) {
    const rowTotal = POLICY_BUCKETS.reduce(
      (sum, _, bucketIndex) => sum + landscape.valueAt(partitionIndex, bucketIndex),
      0,
    );
    const direct = CANDIDATES.filter((candidate) =>
      candidate.partition.ordinal === partitionIndex && stage.survivorMask[candidate.id],
    ).length;
    assert.equal(rowTotal, direct);
  }
});
