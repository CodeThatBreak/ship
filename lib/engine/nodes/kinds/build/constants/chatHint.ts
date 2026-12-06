import 'server-only';

/**
 * B2 (build-standalone-flows.md): the build chat guard's first-turn hint —
 * returned when no plan is materializable at all (no plan-node artifact AND
 * no `input_map.plan` mapping). The C5 hint pattern (pipeline-external-watch.md
 * C5 / resolve-external-branch.md C-R2) applied to the build's own upstream:
 * neutral, names the levers (approve a plan, feed one via the build node's
 * `input_map` in the template editor, or the panel's plan input), no sermon —
 * the "Start build"-labeled send button stops answering a 500.
 */
export const BUILD_CHAT_HINT =
  "No plan to build yet — approve a plan in the Plan panel, or feed one via the build node's input_map (template editor) or the panel's plan input.";
