-- Node-trigger approval-gate cutover (node-trigger-approval-split-plan §8).
-- Rewrites the removed `type: "approval"` start mode and the plan/build
-- unconditional approval hold into the canonical trigger contract:
--
--   {type:"approval", ...}   → {type:"auto", wait_for_approval:true, ...}   (any kind)
--   plan/build (auto/manual) → wait_for_approval:true (they always held)
--   plan/build (debounced)   → the flag is DROPPED — debounced + approval is
--                              rejected by the canonical parser; debounced
--                              wins (the §8 precedence rule) and the dropped
--                              template/node is logged below.
--
-- The mapping's spec (totality + idempotence) is pinned by
-- lib/db/migrateLegacyNodeTrigger.test.ts. `minutes` and `wait_for` are
-- preserved (jsonb `||` merges shallowly). Idempotent: re-running matches
-- nothing. KEEP IN SYNC with lib/db/templateSeeder.ts (the test-reset path
-- seeds the canonical shapes directly).

-- ── 1. flow_template_nodes.trigger — the removed approval start mode ────────
UPDATE flow_template_nodes
SET trigger = trigger || '{"type":"auto","wait_for_approval":true}'::jsonb
WHERE trigger ->> 'type' = 'approval';

-- ── 2. flow_template_nodes.trigger — plan/build keep holding for approval ───
UPDATE flow_template_nodes
SET trigger = trigger || '{"wait_for_approval":true}'::jsonb
WHERE node_template_id IN ('nt_plan', 'nt_build')
  AND trigger ->> 'type' IN ('auto', 'manual')
  AND COALESCE(trigger ->> 'wait_for_approval', '') <> 'true';

-- ── 3. flow_template_nodes.trigger — debounced plan/build drop the flag ─────
-- Log first (the §8 "migration log line" requirement), then strip.
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT id, template_id, node_key FROM flow_template_nodes
    WHERE node_template_id IN ('nt_plan', 'nt_build')
      AND trigger ->> 'type' = 'debounced'
      AND trigger ? 'wait_for_approval'
  LOOP
    RAISE NOTICE 'node_trigger_approval_gate: dropped the approval flag on debounced node % (template %, row %)', rec.node_key, rec.template_id, rec.id;
  END LOOP;
END $$;

UPDATE flow_template_nodes
SET trigger = trigger - 'wait_for_approval'
WHERE node_template_id IN ('nt_plan', 'nt_build')
  AND trigger ->> 'type' = 'debounced'
  AND trigger ? 'wait_for_approval';

-- ── 4. flows.template_graph — the frozen per-flow graph snapshots ───────────
-- The same three rules over every nodes[*].trigger (nodes carry nodeTemplateId).
UPDATE flows
SET template_graph = jsonb_set(flows.template_graph, '{nodes}', rewritten.nodes)
FROM (
  SELECT
    f.id,
    COALESCE((
      SELECT jsonb_agg(
        CASE
          WHEN n -> 'trigger' ->> 'type' = 'approval'
            THEN jsonb_set(n, '{trigger}', (n -> 'trigger') || '{"type":"auto","wait_for_approval":true}'::jsonb)
          WHEN n ->> 'nodeTemplateId' IN ('nt_plan', 'nt_build')
               AND n -> 'trigger' ->> 'type' IN ('auto', 'manual')
               AND COALESCE(n -> 'trigger' ->> 'wait_for_approval', '') <> 'true'
            THEN jsonb_set(n, '{trigger}', (n -> 'trigger') || '{"wait_for_approval":true}'::jsonb)
          WHEN n ->> 'nodeTemplateId' IN ('nt_plan', 'nt_build')
               AND n -> 'trigger' ->> 'type' = 'debounced'
               AND n -> 'trigger' ? 'wait_for_approval'
            THEN jsonb_set(n, '{trigger}', (n -> 'trigger') - 'wait_for_approval')
          ELSE n
        END
        ORDER BY ord
      )
      FROM jsonb_array_elements(f.template_graph -> 'nodes') WITH ORDINALITY AS t(n, ord)
    ), f.template_graph -> 'nodes') AS nodes
  FROM flows f
  WHERE f.template_graph IS NOT NULL
    AND jsonb_typeof(f.template_graph -> 'nodes') = 'array'
) AS rewritten
WHERE flows.id = rewritten.id
  AND rewritten.nodes IS DISTINCT FROM flows.template_graph -> 'nodes';
