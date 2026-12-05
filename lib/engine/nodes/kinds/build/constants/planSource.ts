import "server-only";

/**
 * E1 (build-standalone-flows.md): the build trigger's neutral no-plan error.
 * It names the levers (approve a plan, or feed one via the build node's
 * `input_map` in the template editor) instead of the old plan-node sermon
 * ("no plan to build — approve the plan first"), which shouted a plan-node
 * requirement in templates that may have no plan node at all.
 */
export const NO_PLAN_YET =
  "no plan to build yet — approve a plan first, or feed one via the build node's input_map (template editor)";
