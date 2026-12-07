-- Seed the A11y fixer starter template (KEEP IN SYNC with lib/db/templateSeeder.ts
-- and docs/flow-templates/a11y-fixer.yaml).

INSERT INTO node_templates (id, key, name, kind, version, description, icon, config, is_builtin, created_at, updated_at) VALUES
  ('nt_st_a11y_fix', 'a11y_fix', 'A11y fix', 'agent', 1,
    'Agent-mode run that fixes accessibility issues from a Jira ticket via the a11y-agent workflow', 'Bot',
    '{"mode":"agent","output":"json","mcp_sources":["all"],"agent_tools":["create_change_request"],"retry_budget":1,"produces":["branch","diff"],"effects":{"afterApproval":["create_change_request"]},"prompt":"You are working on task \"{{task.key}} — {{task.summary}}\".\n\nInstructions:\n- Analyze Jira ticket {{task.key}}. Prefer atlassian-mcp `jira_get_issue`; if MCP is unavailable, ask the user to paste the ticket description in chat.\n- Act as a11y-agent. Read `.cursor/spr-agents/a11y-agent/a11y-agent.md`, then follow\n`.cursor/spr-agents/a11y-agent/workflows/a11y-fix-from-ticket.md` end to end\n- After you''ve made the changes, verify that the pre-commit hooks pass, there''s no type error and commit.","output_schema":{"type":"object","required":["branch","branchName"],"properties":{"branch":{"type":"string"},"branchName":{"type":"string"}}},"output_schema_ts":"{ branch: string, branchName: string }"}',
    false, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO flow_templates (id, name, description, version, is_builtin, trigger, hidden, created_at, updated_at) VALUES
  ('tpl_a11y_fixer', 'A11y fixer',
    'Fix accessibility issues from a Jira ticket via the a11y-agent workflow, then run pipeline → review → resolve.',
    1, true, '{"type":"manual","taskType":"jira"}', false, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO flow_template_nodes (id, template_id, node_key, node_template_id, label, trigger, join_mode, config, input_map, created_at, updated_at) VALUES
  ('ftn_a11y_fixer_a11y_fix',  'tpl_a11y_fixer', 'a11y_fix',  'nt_st_a11y_fix', NULL, '{"type":"auto"}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_pipeline',  'tpl_a11y_fixer', 'pipeline',  'nt_pipeline',    NULL, '{"type":"auto","wait_for":"pipeline"}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_review',    'tpl_a11y_fixer', 'review',    'nt_review',      NULL, '{"type":"auto"}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_resolve',   'tpl_a11y_fixer', 'resolve',   'nt_resolve',     NULL, '{"type":"debounced","minutes":10,"wait_for":"comments"}', 'all', '{}', '{}', now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO flow_template_edges (id, template_id, from_key, to_key, kind, label, condition, created_at, updated_at) VALUES
  ('fte_a11y_fixer_a11y_fix_pipeline', 'tpl_a11y_fixer', 'a11y_fix', 'pipeline', 'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_pipeline_review',   'tpl_a11y_fixer', 'pipeline', 'review',   'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_review_resolve',    'tpl_a11y_fixer', 'review',   'resolve',  'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_resolve_pipeline',  'tpl_a11y_fixer', 'resolve',  'pipeline', 'loop', NULL, 'nodes.resolve.output.pushed = true', now(), now())
ON CONFLICT DO NOTHING;