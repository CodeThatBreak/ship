-- Bring the seeded A11y fixer starter (20261201120000_a11y_fixer_starter_seed)
-- to the coverage-gate shape of docs/flow-templates/a11y-fixer.yaml:
-- a11y_fix → coverage_gate (script) → fix_coverage | pipeline → review → resolve,
-- with the resolve → pipeline re-entry loop unchanged. Running flows keep their
-- snapshotted graph semantics — only the template rows move.
-- KEEP IN SYNC with lib/db/templateSeeder.ts and docs/flow-templates/a11y-fixer.yaml.

INSERT INTO node_templates (id, key, name, kind, version, description, icon, config, is_builtin, created_at, updated_at) VALUES
  ('nt_st_coverage_gate', 'coverage_gate', 'Coverage gate', 'script', 1,
    'Local coverage-report gate (.gitlab-ci.yml equivalent): publishes {passed, failures} — never fails the node, the graph routes on it', 'Terminal',
    jsonb_build_object(
      'runtime', 'node',
      'cwd', 'workspace',
      'timeout_ms', 3600000,
      'env', jsonb_build_array('TARGET_BRANCH'),
      'script', $coverage_script$const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const LOG_FILE = './coverage-data/local-coverage-run.log';
const TAIL_LINES = 60;
const FAILURE_CAP = 8000;

const run = (cmd, args, extraEnv = {}) => {
  try {
    return { ok: true, out: execFileSync(cmd, args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, ...extraEnv },
    }) };
  } catch (e) {
    const out = e && typeof e === 'object' ? `${e.stdout ?? ''}${e.stderr ?? ''}` : String(e);
    return { ok: false, out };
  }
};

// Diff base: explicit TARGET_BRANCH wins, otherwise the merge-base with
// origin/main — the same SHA the CI job passes as
// $CI_MERGE_REQUEST_DIFF_BASE_SHA.
let targetBranch = process.env.TARGET_BRANCH || '';
if (!targetBranch) {
  const mergeBase = run('git', ['merge-base', 'HEAD', 'origin/main']);
  if (!mergeBase.ok) {
    return {
      passed: false,
      failures:
        'Could not resolve the merge-base with origin/main. ' +
        "Run 'git fetch origin main' first, or set TARGET_BRANCH explicitly.",
    };
  }
  targetBranch = mergeBase.out.trim();
}

// The pipeline script (packages/internal-scripts/testCoverage/
// testCoverage.sh) deliberately ignores jest's exit code — test
// pass/fail is gated by the separate test job in CI. So we capture
// everything and detect jest failures from the summary ourselves.
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
const coverage = run('yarn', ['test-coverage'], { TARGET_BRANCH: targetBranch });
fs.writeFileSync(LOG_FILE, coverage.out);

const lines = coverage.out.split('\n');
const testsLine = lines.filter((line) => /^Tests:/.test(line)).pop() ?? '';
const testsFailed = testsLine.includes(' failed');
const passed = coverage.ok && !testsFailed;
if (passed) return { passed: true, failures: '' };

// Failure details: compliance failures are printed with the 🚨 marker
// by calculateCoveragePercentage; without one, keep the output tail.
let failures = '';
const marker = lines.findIndex((line) => line.includes('🚨'));
failures = (marker >= 0 ? lines.slice(marker, marker + TAIL_LINES) : lines.slice(-TAIL_LINES)).join('\n');
if (testsFailed) {
  const failing = lines.filter((line) => /^(FAIL|Tests:|Snapshots:)/.test(line)).join('\n');
  failures += `\n\nFailing tests:\n${failing || `(no failure lines found; see ${LOG_FILE})`}`;
}
return { passed: false, failures: failures.slice(0, FAILURE_CAP) };
$coverage_script$,
      'output_schema', jsonb_build_object(
        'type', 'object',
        'required', jsonb_build_array('passed', 'failures'),
        'properties', jsonb_build_object(
          'passed', jsonb_build_object('type', 'boolean'),
          'failures', jsonb_build_object('type', 'string')
        )
      ),
      'output_schema_ts', '{ passed: boolean, failures: string }'
    ),
    false, now(), now()),
  ('nt_st_fix_coverage', 'fix_coverage', 'Fix coverage failures', 'agent', 1,
    'Agent-mode run that fixes the coverage-gate failures on the MR branch', 'Bot',
    jsonb_build_object(
      'mode', 'agent',
      'mcp_sources', jsonb_build_array('all'),
      'retry_budget', 1,
      'produces', jsonb_build_array('branch', 'diff'),
      'prompt', $fix_prompt$You are working on task "{{task.key}} — {{task.summary}}".

The local coverage gate failed on branch {{flow.mr_branch}}. Fix the failures
(failing tests and/or changed-file coverage compliance) on that branch.

Failing output from the coverage gate:
{{nodes.coverage_gate.output.failures}}

The full run log is at `./coverage-data/local-coverage-run.log` in the repo —
read it if the excerpt above is not enough. Do not create a new change request:
commit the fixes to the current branch. Verify the pre-commit hooks pass and
there are no type errors before committing.
$fix_prompt$
    ),
    false, now(), now())
ON CONFLICT (id) DO NOTHING;

UPDATE flow_templates
SET description = 'Fix accessibility issues from a Jira ticket via the a11y-agent workflow, gate the change against the local coverage gate, then run the standard pipeline → review → resolve loop.',
    updated_at = now()
WHERE id = 'tpl_a11y_fixer';

-- Replace the template graph in place (the flow_templates row stays — flows
-- reference it); running flows are unaffected (they run their snapshotted graph).
DELETE FROM flow_template_edges WHERE template_id = 'tpl_a11y_fixer';
DELETE FROM flow_template_nodes WHERE template_id = 'tpl_a11y_fixer';

INSERT INTO flow_template_nodes (id, template_id, node_key, node_template_id, label, trigger, join_mode, config, input_map, created_at, updated_at) VALUES
  ('ftn_a11y_fixer_a11y_fix',      'tpl_a11y_fixer', 'a11y_fix',      'nt_st_a11y_fix',      NULL,                   '{"type":"auto","wait_for_approval":true}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_coverage_gate', 'tpl_a11y_fixer', 'coverage_gate', 'nt_st_coverage_gate', 'Coverage gate',        '{"type":"auto"}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_fix_coverage',  'tpl_a11y_fixer', 'fix_coverage',  'nt_st_fix_coverage',  'Fix coverage failures','{"type":"auto"}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_pipeline',      'tpl_a11y_fixer', 'pipeline',      'nt_pipeline',         NULL,                   '{"type":"auto","wait_for":"pipeline"}', 'all', '{}', '{}', now(), now()),
  ('ftn_a11y_fixer_review',        'tpl_a11y_fixer', 'review',        'nt_review',           NULL,                   '{"type":"auto"}', 'all', $review_config${"excluded_data_blocks": ["taskContext", "diff"], "prompt_body": "Run the code-review agent: read `.cursor/agents/code-review` and review this\nmerge request following it."}$review_config$::jsonb, '{}', now(), now()),
  ('ftn_a11y_fixer_resolve',       'tpl_a11y_fixer', 'resolve',       'nt_resolve',          NULL,                   '{"type":"debounced","minutes":10,"wait_for":"comments"}', 'all', '{}', '{}', now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO flow_template_edges (id, template_id, from_key, to_key, kind, label, condition, created_at, updated_at) VALUES
  ('fte_a11y_fixer_a11y_fix_coverage_gate',      'tpl_a11y_fixer', 'a11y_fix',      'coverage_gate', 'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_coverage_gate_fix_coverage',  'tpl_a11y_fixer', 'coverage_gate', 'fix_coverage',  'next', NULL, 'nodes.coverage_gate.output.passed = false', now(), now()),
  ('fte_a11y_fixer_coverage_gate_pipeline',      'tpl_a11y_fixer', 'coverage_gate', 'pipeline',      'next', NULL, 'nodes.coverage_gate.output.passed = true', now(), now()),
  ('fte_a11y_fixer_fix_coverage_pipeline',       'tpl_a11y_fixer', 'fix_coverage',  'pipeline',      'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_pipeline_review',             'tpl_a11y_fixer', 'pipeline',      'review',        'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_review_resolve',              'tpl_a11y_fixer', 'review',        'resolve',       'next', NULL, NULL, now(), now()),
  ('fte_a11y_fixer_resolve_pipeline',            'tpl_a11y_fixer', 'resolve',       'pipeline',      'loop', NULL, 'nodes.resolve.output.pushed = true', now(), now())
ON CONFLICT DO NOTHING;
