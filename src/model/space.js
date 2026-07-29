export const SOURCE_MODEL = Object.freeze({
  repository: "dreamcatcher-tech/chambers-boot-workbench",
  snapshot: "d500d98fa50157ee81b97c31cc8e27dfad188a55",
  modelCommit: "42b4117981856f53003d41e27544d03091e03341",
  captured: "2026-07-29 NZST",
});

export const RESPONSIBILITIES = Object.freeze(["E", "A", "R", "P", "S"]);

export const RESPONSIBILITY_NAMES = Object.freeze({
  E: "Engine",
  A: "Admission",
  R: "Routing",
  P: "Persistence",
  S: "Supervisor",
});

// The accepted Ark Core profile treats these as defense-in-depth risk edges.
// The strict sensitivity profile promotes them to a hard constraint.
export const CORE_ISOLATION_EDGES = Object.freeze([
  ["E", "A"], ["E", "R"], ["E", "P"], ["E", "S"],
  ["P", "A"], ["P", "R"], ["P", "S"],
  ["S", "A"], ["S", "R"],
]);

export const AXES = Object.freeze({
  boot: Object.freeze(["persistence_first", "gateway_first"]),
  selector: Object.freeze(["atomic", "independent"]),
  writer: Object.freeze(["persistence", "host_agent"]),
  fallback: Object.freeze(["bounded_lkg", "manual_only", "unbounded_auto"]),
  upgrade: Object.freeze(["whole_set", "member_live"]),
  recovery: Object.freeze(["group", "member"]),
  release: Object.freeze(["child_scope", "in_place"]),
  packaging: Object.freeze(["shared_image", "bundle_index", "separate_images"]),
});

export const LABELS = Object.freeze({
  boot: Object.freeze({
    persistence_first: "Persistence-first boot",
    gateway_first: "Bootstrap Gateway first",
  }),
  selector: Object.freeze({
    atomic: "Atomic selection",
    independent: "Independent selection",
  }),
  writer: Object.freeze({
    persistence: "Persistence commits",
    host_agent: "Host Agent commits",
  }),
  fallback: Object.freeze({
    bounded_lkg: "One-use bounded LKG",
    manual_only: "Explicit manual recovery",
    unbounded_auto: "Unbounded automatic rollback",
  }),
  upgrade: Object.freeze({
    whole_set: "Whole-set upgrade",
    member_live: "Member live upgrade",
  }),
  recovery: Object.freeze({
    group: "Whole-appliance restart",
    member: "Member repair",
  }),
  release: Object.freeze({
    child_scope: "Rehearsed child scope",
    in_place: "In-place replacement",
  }),
  packaging: Object.freeze({
    shared_image: "Shared Ark Core image",
    bundle_index: "OCI bundle index",
    separate_images: "Separate role images",
  }),
});

export function generatePartitions(items = RESPONSIBILITIES) {
  let partitions = [[]];
  for (const item of items) {
    const next = [];
    for (const partition of partitions) {
      for (let index = 0; index < partition.length; index += 1) {
        const clone = partition.map((block) => [...block]);
        clone[index].push(item);
        next.push(clone);
      }
      next.push([...partition.map((block) => [...block]), [item]]);
    }
    partitions = next;
  }

  return partitions.map((partition, ordinal) => Object.freeze({
    blocks: Object.freeze(partition.map((block) => Object.freeze(block))),
    ordinal,
    key: partition.map((block) => block.join("+")).join(" | "),
    chamberCount: partition.length,
  }));
}

function cartesianAxes(axes) {
  let rows = [{}];
  for (const [name, values] of Object.entries(axes)) {
    rows = rows.flatMap((row) => values.map((value) => ({ ...row, [name]: value })));
  }
  return rows;
}

export function generatePolicies() {
  return cartesianAxes(AXES).map((policy, ordinal) => Object.freeze({ ...policy, ordinal }));
}

export const PARTITIONS = Object.freeze(generatePartitions());
export const POLICIES = Object.freeze(generatePolicies());
export const PARTITION_COUNT = PARTITIONS.length;
export const POLICY_COUNT = POLICIES.length;
export const CANDIDATE_COUNT = PARTITION_COUNT * POLICY_COUNT;

export const CANDIDATES = Object.freeze(PARTITIONS.flatMap((partition) =>
  POLICIES.map((policy) => Object.freeze({
    id: partition.ordinal * POLICY_COUNT + policy.ordinal,
    partition,
    policy,
  })),
));

export function candidateByCoordinate(row, column) {
  if (!Number.isInteger(row) || !Number.isInteger(column)) return null;
  if (row < 0 || row >= PARTITION_COUNT || column < 0 || column >= POLICY_COUNT) return null;
  return CANDIDATES[row * POLICY_COUNT + column];
}

export function coordinateForCandidate(candidate) {
  return Object.freeze({ row: candidate.partition.ordinal, column: candidate.policy.ordinal });
}

export function conflictViolations(partition) {
  const blockOf = new Map();
  partition.blocks.forEach((block, blockIndex) => {
    block.forEach((item) => blockOf.set(item, blockIndex));
  });
  return CORE_ISOLATION_EDGES.filter(([left, right]) => blockOf.get(left) === blockOf.get(right));
}

export function hasGatewayPair(partition) {
  return partition.blocks.some((block) => block.includes("A") && block.includes("R"));
}

export function hostRootSemanticCost(partition) {
  const tasks = partition.blocks.length;
  const orchestrationEdges = Math.max(0, tasks - 1);
  return tasks + orchestrationEdges;
}

export function formatCandidateId(candidateOrId) {
  const id = typeof candidateOrId === "number" ? candidateOrId : candidateOrId.id;
  return `A-${String(id).padStart(5, "0")}`;
}

export function labelForPolicy(axis, value) {
  return LABELS[axis]?.[value] ?? value;
}
