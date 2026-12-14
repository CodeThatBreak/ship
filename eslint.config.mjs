import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { FlatCompat } from '@eslint/eslintrc';
import { FROZEN_PHASE0_OFFENDERS } from './eslint/frozenPhase0Offenders.mjs';
import { RAW_SQL_CONTAINMENT } from './eslint/rawSqlContainment.mjs';
import { API_CLIENT_CONTAINMENT } from './eslint/apiClientContainment.mjs';
import { devflowPlugin } from './eslint/rules/devflowPlugin.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const UI_PRIMITIVES_MESSAGE =
  'components/ui/ holds shadcn primitives only. Put custom code in components/, components/shared/ or a feature folder.';

const PHASE0_DOWNGRADED_RULES = {
  'react-hooks/exhaustive-deps': 'warn',
  '@typescript-eslint/no-explicit-any': 'warn',
  '@typescript-eslint/no-non-null-assertion': 'warn',
};

/**
 * Naming convention (AGENTS.md §2.9, target-architecture §12, decision Q11).
 *
 * Scoped to the step's enforceable core — variables, functions, parameters,
 * methods, accessors, type-likes. Two blanket checks were tried and REJECTED
 * after measuring the noise:
 * - a `default` selector (flags type/object-literal properties repo-wide):
 *   ~1600 systemic offenders in non-engine wire shapes — DB-row-aliased types
 *   in `types/**`, test fixtures, config-map keys (vitest's `"@"` alias).
 * - an `objectLiteralProperty` check scoped to `lib/engine/**`: still ~150
 *   offenders that are legitimate external contracts, not naming drift —
 *   DB-row keys (`created_at`, `mr_url`), YAML template keys (`join_mode`,
 *   `input_map`), HTTP headers (`content-type`), env keys, UPPER_CASE lookup
 *   tables (`STATUS`, `EVENT_KIND` maps). Properties stay unchecked; the
 *   camelCase discipline for engine payload KEYS is carried by the Zod
 *   schemas + typed row mappers, and the Prisma schema arch test
 *   (`prismaSchemaCasing.test.ts`).
 *
 * Scoping decisions:
 * - `leadingUnderscore: "allow"` — the repo already uses leading underscores
 *   for intentionally-unused parameters (`_req`, `_host`, `_data`) throughout
 *   `app/api/**` route handlers and provider callbacks.
 * - `const` variables additionally allow UPPER_CASE (true compile-time
 *   constants: `as const` domain objects, tuning values, Next.js `GET`/`POST`
 *   route exports) and PascalCase (React components and Zod schemas are
 *   declared as PascalCase `const` values by repo convention — AGENTS §2.9
 *   and the user rules). A `let`/`var` in UPPER_CASE or PascalCase remains an
 *   error via the general `variable` entry.
 * - `function` allows PascalCase (React components declared as `function`
 *   declarations across `components/**`/`app/**` — the shadcn primitive
 *   pattern — and Next.js page components) and UPPER_CASE (Next.js route
 *   handler exports `GET`/`POST`/`PUT`/`DELETE`/`PATCH`). The `lib/**` block
 *   below re-tightens functions to camelCase-only where no components exist.
 * - `parameter` allows PascalCase (component-typed props destructured as
 *   `icon: Icon` — a JSX element must bind PascalCase to render as a
 *   component).
 * - `method` is filtered to identifier-like names: quoted wire keys used as
 *   object-method keys (`"origin/main..feature/fix"` git ranges in test
 *   harnesses) are external contracts, not method names.
 * - `enumMember` allows PascalCase/UPPER_CASE (the one TS enum,
 *   `PlanTurnKind`, uses PascalCase members by convention).
 */
const NAMING_CONVENTION_RULE = [
  'error',
  { selector: 'variable', format: ['camelCase'], leadingUnderscore: 'allow' },
  {
    selector: 'variable',
    modifiers: ['const'],
    format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
    leadingUnderscore: 'allow',
  },
  { selector: 'function', format: ['camelCase', 'PascalCase', 'UPPER_CASE'] },
  { selector: 'parameter', format: ['camelCase', 'PascalCase'], leadingUnderscore: 'allow' },
  {
    selector: 'method',
    format: ['camelCase'],
    filter: { regex: '^[A-Za-z$_][A-Za-z0-9$_]*$', match: true },
  },
  { selector: 'accessor', format: ['camelCase'] },
  { selector: 'enumMember', format: ['PascalCase', 'UPPER_CASE'] },
  { selector: 'typeLike', format: ['PascalCase'] },
];

// lib/** has no React components and no Next route exports: functions and
// methods are camelCase, full stop (engine included).
const LIB_NAMING_CONVENTION_RULE = [
  'error',
  { selector: 'variable', format: ['camelCase'], leadingUnderscore: 'allow' },
  {
    selector: 'variable',
    modifiers: ['const'],
    format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
    leadingUnderscore: 'allow',
  },
  { selector: 'function', format: ['camelCase'] },
  { selector: 'parameter', format: ['camelCase', 'PascalCase'], leadingUnderscore: 'allow' },
  {
    selector: 'method',
    format: ['camelCase'],
    filter: { regex: '^[A-Za-z$_][A-Za-z0-9$_]*$', match: true },
  },
  { selector: 'accessor', format: ['camelCase'] },
  { selector: 'enumMember', format: ['PascalCase', 'UPPER_CASE'] },
  { selector: 'typeLike', format: ['PascalCase'] },
];

const LIB_CLIENT_IMPORT_PATTERNS = [
  {
    group: [
      '**/lib/**',
      '!**/lib/utils',
      '!**/lib/modelSpec',
      '!**/lib/format',
      '!**/lib/usage',
      '!**/lib/groupEvents',
      '!**/lib/jsonata',
    ],
    message:
      'lib/ is server-only. Only lib/utils, lib/modelSpec, lib/format, lib/usage, lib/groupEvents and lib/jsonata (all pure) may be imported by client code; fetch data through API routes and move shared client types to types/.',
  },
];

/**
 * Rule split between the UI and backend surfaces.
 *
 * The React surface (app/ pages and layouts, components, hooks, modules) keeps
 * the React, React Hooks, Next.js and jsx-a11y rules from
 * `next/core-web-vitals`. The server surface listed in BACKEND_FILES has no
 * JSX and no React lifecycle, so those rules are switched off there. Tests are
 * left untouched (they render UI components).
 *
 * This is a rule-scope split only: the TypeScript parser and TS rules still
 * apply to every file.
 */
const BACKEND_FILES = [
  'lib/**/*.{ts,tsx}',
  'app/api/**/*.{ts,tsx}',
  'scripts/**/*.{ts,tsx}',
  'worker/**/*.{ts,tsx}',
  'prisma/**/*.ts',
  'loaders/**/*.{ts,tsx}',
  'constants/**/*.ts',
  'types/**/*.ts',
  '*.ts',
];

// Every React/Next/JSX rule enabled by next/core-web-vitals. Kept explicit
// (no plugin enumeration) so the split is readable and stable across plugin
// upgrades.
const UI_ONLY_RULES = [
  // react
  'react/display-name',
  'react/jsx-key',
  'react/jsx-no-comment-textnodes',
  'react/jsx-no-duplicate-props',
  'react/jsx-no-target-blank',
  'react/jsx-no-undef',
  'react/jsx-uses-react',
  'react/jsx-uses-vars',
  'react/no-children-prop',
  'react/no-danger-with-children',
  'react/no-deprecated',
  'react/no-direct-mutation-state',
  'react/no-find-dom-node',
  'react/no-is-mounted',
  'react/no-render-return-value',
  'react/no-string-refs',
  'react/no-unescaped-entities',
  'react/no-unknown-property',
  'react/no-unsafe',
  'react/prop-types',
  'react/react-in-jsx-scope',
  'react/require-render-return',
  // react-hooks
  'react-hooks/rules-of-hooks',
  'react-hooks/exhaustive-deps',
  // @next/next
  '@next/next/google-font-display',
  '@next/next/google-font-preconnect',
  '@next/next/next-script-for-ga',
  '@next/next/no-async-client-component',
  '@next/next/no-before-interactive-script-outside-document',
  '@next/next/no-css-tags',
  '@next/next/no-head-element',
  '@next/next/no-html-link-for-pages',
  '@next/next/no-img-element',
  '@next/next/no-page-custom-font',
  '@next/next/no-styled-jsx-in-document',
  '@next/next/no-sync-scripts',
  '@next/next/no-title-in-document-head',
  '@next/next/no-typos',
  '@next/next/no-unwanted-polyfillio',
  '@next/next/inline-script-id',
  '@next/next/no-assign-module-variable',
  '@next/next/no-document-import-in-page',
  '@next/next/no-duplicate-head',
  '@next/next/no-head-import-in-document',
  '@next/next/no-script-component-in-head',
  // jsx-a11y
  'jsx-a11y/alt-text',
  'jsx-a11y/aria-props',
  'jsx-a11y/aria-proptypes',
  'jsx-a11y/aria-unsupported-elements',
  'jsx-a11y/role-has-required-aria-props',
  'jsx-a11y/role-supports-aria-props',
];

const NO_BARREL_MESSAGE =
  'Do not import through index barrels or bare feature paths — import the concrete module file (see AGENTS.md §2.3).';

const FEATURE_BARREL_PATTERNS = [
  {
    regex: '^@/components/(builder|chat|flows|layout|settings|shared|tasks|templateEditor|templates)$',
    message: NO_BARREL_MESSAGE,
  },
  {
    regex: '^@/components/shared/dataTable$',
    message: NO_BARREL_MESSAGE,
  },
  {
    regex: '/index$',
    message: NO_BARREL_MESSAGE,
  },
];

// T36 status/event selectors (shared by the engine status block and the
// containment-files status block below — a later flat-config
// `no-restricted-syntax` replaces an earlier one for matching files, so the
// raw-SQL selector must ride along everywhere except the containment files,
// where the status-only block re-applies just these two).
const RAW_SQL_SELECTOR =
  'CallExpression[callee.property.name=/^\\$(queryRawUnsafe|executeRawUnsafe)$/], TaggedTemplateExpression[tag.property.name=/^\\$(queryRaw|executeRaw)$/]';
const RAW_SQL_MESSAGE =
  'Raw SQL outside the containment list is banned (ORM-first, AGENTS.md §0). Use the Prisma query API, or move the statement behind an allowlisted invariant site — see docs/orm-migration/README.md.';
const STATUS_VALUES =
  'pending|waiting|running|awaiting_approval|approved|done|failed|skipped|building|active|finished|error|cancelled|canceled|success|manual|blocked|created|preparing|waiting_for_resource|scheduled|open|resolved|resolving|wontfix|draft|superseded|queued|claimed|provisioning|destroying';
const STATUS_LITERAL_SELECTOR = `BinaryExpression[operator=/^(===|!==)$/][left.type='MemberExpression'][left.property.name='status'][right.type='Literal'][right.value=/^(${STATUS_VALUES})$/], BinaryExpression[operator=/^(===|!==)$/][right.type='MemberExpression'][right.property.name='status'][left.type='Literal'][left.value=/^(${STATUS_VALUES})$/]`;
const STATUS_LITERAL_MESSAGE =
  'Raw status literal compared against `.status` (T36, AGENTS.md §2.7). Use the named constant (NODE_STATUS/RUN_STATUS/PIPELINE_STATUS/COMMENT_STATUS/PLAN_STEP_STATUS/BRANCH_STATUS/…) derived from lib/db/constants/rowStatuses.ts — see lib/engine/constants/vocabulary.ts and nodeStatus.ts.';
const EVENT_KIND_VALUES =
  'lifecycle|error|mr_failed|pipeline|log|assistant|thinking|tool|status|input_contract_violation|output_contract_violation|output_retry|output_exhausted|agent_reported|agent_replied|agent_reported_failure|skipped_duplicate_trigger|config_updated|effect_contract_violation|loop_cap_exceeded';
const EVENT_KIND_LITERAL_SELECTOR = `BinaryExpression[operator=/^(===|!==)$/][left.type='MemberExpression'][left.property.name='type'][right.type='Literal'][right.value=/^(${EVENT_KIND_VALUES})$/], BinaryExpression[operator=/^(===|!==)$/][right.type='MemberExpression'][right.property.name='type'][left.type='Literal'][left.value=/^(${EVENT_KIND_VALUES})$/]`;
const EVENT_KIND_LITERAL_MESSAGE =
  'Raw event-kind literal compared against `.type` (T36, AGENTS.md §2.7). Use EVENT_KIND from lib/engine/constants/vocabulary.ts.';

const eslintConfig = [
  {
    ignores: [
      '.next/**',
      'out/**',
      'next-env.d.ts',
      'nextEnv.d.ts',
      'tsconfig.tsbuildinfo',
      'workspaces/**',
      '.agents/**',
      'data/**',
      'lib/eslintPolicyProbe.ts',
    ],
  },

  // Next.js core rules (includes react-hooks and react plugins)
  ...compat.extends('next/core-web-vitals', 'next/typescript'),

  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      // AGENTS.md §5: error in app/components/hooks; legacy lib/ offenders stay
      // on the frozen list below until burn-down (Task 03).
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },

  {
    files: FROZEN_PHASE0_OFFENDERS,
    rules: PHASE0_DOWNGRADED_RULES,
  },

  // UI-only rules off on the server surface (see UI_ONLY_RULES). Placed after
  // the phase-0 downgrades so it also wins for frozen lib/ files.
  {
    files: BACKEND_FILES,
    rules: Object.fromEntries(UI_ONLY_RULES.map(rule => [rule, 'off'])),
  },

  {
    files: ['lib/**/*.ts', 'lib/**/*.tsx'],
    ignores: ['lib/eslintPolicyProbe.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'warn',
    },
  },

  {
    files: ['app/api/**/route.ts'],
    plugins: {
      devflow: devflowPlugin,
    },
    rules: {
      'devflow/require-nodejs-runtime': 'error',
    },
  },

  // components/ui/ is shadcn primitives only, except the explicitly supported
  // formFields design-system modules. ui primitives may import each other
  // (shadcn composition, button → separator etc.) — only non-ui components/**
  // paths are restricted for them.
  {
    files: ['components/ui/**/*.{ts,tsx}'],
    ignores: ['components/ui/formFields/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/components/**',
                '!@/components/ui',
                '!@/components/ui/**',
                '@/hooks/**',
                '@/lib/**',
                '@/constants/**',
              ],
              message: UI_PRIMITIVES_MESSAGE,
            },
          ],
        },
      ],
    },
  },

  // No barrel imports (AGENTS.md §2.3). Deep paths to concrete modules are allowed.
  // lib/ is server-only: better-sqlite3, node APIs and env access must never
  // be pulled into client bundles via app/ or components/.
  // Allowlist (client-safe lib modules — pure, no server imports; see AGENTS.md
  // §2.3 and docs/architecture/):
  // - lib/utils (cn() helper)
  // - lib/modelSpec (model-spec helpers/types)
  // - lib/format (run/tool meta formatters — no server deps; grep-verified)
  // - lib/usage (token-usage semantics — deliberately dependency-free)
  // - lib/groupEvents (activity-feed grouping — client-side by design)
  // - lib/jsonata (pure JSONata evaluator — no store/engine/server imports;
  //   used by both the engine runtime and the template editor's compile checks)
  // The lib patterns match both "@/" alias specifiers and relative
  // ("../lib/…") specifiers at any depth. engine/ modules are NOT allowlisted
  // — their client-needed pieces live in types/ and feature-local modules.
  //
  // app/api/** route files are EXEMPT: routes are server-side (Node runtime,
  // better-sqlite3 lives there) — same disposition the server pages got via
  // the sanctioned loaders/ seam.
  {
    files: [
      'app/**/*.{ts,tsx}',
      'components/**/*.{ts,tsx}',
      'hooks/**/*.{ts,tsx}',
      'constants/**/*.ts',
      'modules/**/*.{ts,tsx}',
    ],
    ignores: ['components/ui/**', 'app/api/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [...LIB_CLIENT_IMPORT_PATTERNS, ...FEATURE_BARREL_PATTERNS],
        },
      ],
    },
  },

  {
    files: ['types/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...LIB_CLIENT_IMPORT_PATTERNS.map(pattern => ({
              ...pattern,
              allowTypeImports: true,
            })),
          ],
        },
      ],
    },
  },

  // Node implementations go through NodeSupport (lib/engine/nodes/shared) —
  // the seam that owns every node/artifact/run/event write (T1). Def files
  // never import the db module directly. Exempted: the base/seam sidecars
  // themselves (shared/** — NodeSupport, AgentRunner…), the declarative
  // instantiation factory, the collision-free branch-store and
  // merge-request services, and tests (they isolate the DB singleton).
  {
    files: ['lib/engine/nodes/**/*.ts'],
    ignores: [
      'lib/engine/nodes/shared/**',
      'lib/engine/nodes/declarative.ts',
      'lib/engine/nodes/kinds/build/branch-store.ts',
      'lib/engine/nodes/chains/sdlc-chain.ts',
      'lib/engine/nodes/kinds/merge-request/**',
      '**/*.test.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            // The db module itself (`../db`, `../../db`, `../../../db`) — row
            // mapper *type* imports from `db/rows` stay allowed.
            {
              regex: '^(\\.\\./)+db$',
              message:
                'Node implementations go through NodeSupport (this.support) — every node/artifact/run/event write has a named method there. Import db only from the seam (shared/node-support.ts).',
            },
          ],
        },
      ],
    },
  },

  // T34 barrel ratchet (AGENTS.md §2.3): the `nodeSharedExports` facade is
  // deleted — no file may import it (static, dynamic, or `import()` type),
  // and no file directly under `lib/engine/nodes/shared/` may be a re-export
  // barrel. Implemented as a devflow rule (not `import/no-restricted-paths`,
  // which this repo does not load) alongside the `require-nodejs-runtime`
  // rule; the mirror arch scan is
  // tests/architecture/noNodeSharedBarrel.test.ts. Subdomain facades in
  // shared subfolders (agent/replyEnvelope, agent/outputError) are unaffected.
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['lib/eslintPolicyProbe.ts'],
    plugins: {
      devflow: devflowPlugin,
    },
    rules: {
      'devflow/no-node-shared-barrel': 'error',
    },
  },

  // Naming convention (AGENTS.md §2.9, target-architecture §12, decision Q11).
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/naming-convention': NAMING_CONVENTION_RULE,
    },
  },

  // lib/** has no components/routes: backend functions stay camelCase.
  {
    files: ['lib/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/naming-convention': LIB_NAMING_CONVENTION_RULE,
    },
  },

  // Raw-SQL ratchet (orm-migration Task 12, AGENTS.md §0): lib/** bans the
  // Prisma raw-SQL call/tagged-template shapes outside the containment
  // allowlist. The allowlist lives in one module shared with the architecture
  // scan (tests/architecture/noRawSqlOutsideContainment.test.ts) so the two
  // gates cannot drift — each entry's invariant justification lives there too.
  // The deleted db.get/db.run/db.all helpers have no callable shape left to
  // lint; their reintroduction is caught textually by the architecture scan.
  {
    files: ['lib/**/*.ts'],
    ignores: RAW_SQL_CONTAINMENT,
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression[callee.property.name=/^\\$(queryRawUnsafe|executeRawUnsafe)$/], TaggedTemplateExpression[tag.property.name=/^\\$(queryRaw|executeRaw)$/]',
          message:
            'Raw SQL outside the containment list is banned (ORM-first, AGENTS.md §0). Use the Prisma query API, or move the statement behind an allowlisted invariant site — see docs/orm-migration/README.md.',
        },
      ],
    },
  },

  // Client-transport ratchet (docs/query-mutation-infra-plan.md): the client
  // surface calls the typed verbs in hooks/api/utils/apiClient.ts (apiGet/apiPost/…) —
  // never bare fetch(/apiFetch( or the legacy fetchJson/postJson/patchJson
  // helpers. The sanctioned raw hatch is apiFetchRaw + throwIfNotOk
  // (hooks/api/helpers/apiHelpers.ts). The allowlist (transport internals + frozen
  // pre-existing offenders) is shared with the architecture scan
  // (tests/architecture/apiClientContainment.test.ts); shrink it as files
  // migrate. Server routes (app/api/**) are exempt.
  {
    files: [
      'app/**/*.{ts,tsx}',
      'components/**/*.{ts,tsx}',
      'hooks/**/*.{ts,tsx}',
      'modules/**/*.{ts,tsx}',
    ],
    ignores: [...API_CLIENT_CONTAINMENT, 'app/api/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name='fetch'], CallExpression[callee.name='apiFetch'], CallExpression[callee.name='fetchJson'], CallExpression[callee.name='postJson'], CallExpression[callee.name='patchJson']",
          message:
            'Raw client transport is banned outside hooks/api/utils/apiClient.ts (safe context: hooks/api/utils/apiClient.ts + hooks/localApiToken.ts). Use apiGet/apiPost/apiPatch/apiPut/apiDelete from hooks/api/apiClient, the useQuery/useMutation hooks in hooks/api/, or the apiFetchRaw + throwIfNotOk hatch for stream/text — see docs/query-mutation-infra-plan.md and eslint/apiClientContainment.mjs.',
        },
      ],
    },
  },

  // Status/event vocabulary ratchet (T36, AGENTS.md §2.7): in lib/engine, a
  // raw status literal compared against a `.status` member (or a raw event
  // kind against `.type`) must go through the named constants instead —
  // `NODE_STATUS`/`RUN_STATUS`/`PIPELINE_STATUS`/`COMMENT_STATUS`/… derived
  // from `lib/db/constants/rowStatuses.ts`, and `EVENT_KIND`. Scoped to
  // member comparisons so unrelated string domains that happen to share a
  // spelling (trigger `type: 'manual'`, HTTP redirects, …) are not flagged;
  // tests/fixtures are exempt. The raw-SQL selector rides along because a
  // later flat-config `no-restricted-syntax` replaces the earlier one
  // (selectors/messages shared via the consts above `eslintConfig`).
  {
    files: ['lib/engine/**/*.ts'],
    ignores: [...RAW_SQL_CONTAINMENT, '**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: RAW_SQL_SELECTOR, message: RAW_SQL_MESSAGE },
        { selector: STATUS_LITERAL_SELECTOR, message: STATUS_LITERAL_MESSAGE },
        { selector: EVENT_KIND_LITERAL_SELECTOR, message: EVENT_KIND_LITERAL_MESSAGE },
      ],
    },
  },

  // Containment files (raw SQL sanctioned there): the status/event ratchet
  // still applies, the raw-SQL ban does not — this status-only block layers
  // after the engine block above for exactly those files.
  {
    files: RAW_SQL_CONTAINMENT,
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: STATUS_LITERAL_SELECTOR, message: STATUS_LITERAL_MESSAGE },
        { selector: EVENT_KIND_LITERAL_SELECTOR, message: EVENT_KIND_LITERAL_MESSAGE },
      ],
    },
  },
];

export default eslintConfig;
