# Architecture Atlas Lab

A separate visual laboratory for exploring a bounded architecture solution space without changing the source synthesis workbench.

**Live:** <https://dreamcatcher-tech.github.io/architecture-atlas-lab/>

## Three linked projections

1. **Exact 2D candidate map** — one cell per bounded candidate, with zoom, hover, pinning, and stage-by-stage elimination.
2. **Constraint convergence DAG** — alluvial survivor flows, rejection sinks, marginal pruning, and reorderable explanatory/evaluation schedules.
3. **3D density landscape** — a rotatable exact-count column field whose heights collapse as constraints are applied.

All three views share one deterministic model and one solver timeline. They are projections, not independent sources of architectural truth.

## Bounded source model

The seed grammar is derived from `dreamcatcher-tech/chambers-boot-workbench` at commit `d500d98fa50157ee81b97c31cc8e27dfad188a55` and its model change `42b4117981856f53003d41e27544d03091e03341`.

It declares:

- 52 set partitions of `Engine`, `Admission`, `Routing`, `Persistence`, and `Supervisor`;
- 576 lifecycle-policy combinations;
- 29,952 bounded candidates.

This repository is deliberately independent. It does not modify or replace the source synthesis repository, Fundamentals, the Configuration Atlas, or their authority.

## Run

```bash
npm install
npm run check
npm run dev
```

## Architecture

```text
src/model/space.js       finite grammar and candidate identities
src/model/solver.js      pure constraints, profiles, objectives, receipts
src/model/projections.js exact grid, DAG, and 3D aggregate projections
src/views/*              browser renderers
src/app.js               synchronized timeline and interaction state
```

## Interpretation boundary

The tool demonstrates **bounded completeness inside the declared grammar**. A solver result is `model-valid`; it does not by itself prove implementation conformance or human ratification.

## License

MIT
