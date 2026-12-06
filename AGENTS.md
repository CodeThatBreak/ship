# AGENTS.md: DevFlow

Rules for AI agents and contributors working in this repository.

**Stack:** Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind v4, TanStack Query, Postgres + Prisma

Where a rule here conflicts with an existing pattern in neighboring files, follow the rule for new code and flag the mismatch in the PR description. Do not rewrite untouched code.

The flow engine's architecture — the transition authority, the contract/effect layers, durable waits and leases, the trigger gateway and worker process, the engine module layout — is specified in [`docs/engine-overhaul/target-architecture.md`](docs/engine-overhaul/target-architecture.md). Read it before touching `lib/engine/**`: its invariants are acceptance criteria (each enforced by a test), not suggestions. Working recipes live in [`docs/coding-patterns.md`](docs/coding-patterns.md).

> Note: `docs/engine-overhaul/target-architecture.md`, `docs/orm-migration/README.md` and `docs/review-tasks/` are referenced in this file but do not exist in this checkout. Flagged, not created.

---

## 0. Commands and Definition of Done

```bash
npm run dev          # dev server
npm run build        # production build
npm run typecheck    # tsc --noEmit
npm run lint         # eslint
npm test             # vitest
npm run check        # typecheck + lint + test
node scripts/seed-demo-flow.mjs           # demo SDLC flow (DEMO-142); --reset removes it
node scripts/seed-custom-flow.mjs         # custom template demo (DEMO-201); --reset
```

The seed scripts for the removed child-flow and branch-refine demos were deleted with those features; see [`docs/child-flow-removal.md`](docs/child-flow-removal.md).

A task is done only when all of these are true:

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass
- [ ] No new raw SQL outside the containment list (`tests/architecture/noRawSqlOutsideContainment.test.ts`; the list and its justifications live in `docs/orm-migration/README.md`)
- [ ] Diff is focused: no unrelated reformatting or renames
- [ ] Every async UI has loading, error and empty states
- [ ] New service classes and row mappers have tests
- [ ] Violations found in touched code are fixed; anything else is flagged in the PR description

---

## 1. Safety Rules (read first)

- Never run a seed script with `--reset` (or any destructive seed) against a database that is not the demo DB. Seed scripts target `config.db.demoUrl()` only — check `DATABASE_URL` (the target database must be `devflow`) and `NODE_ENV` first. Affected scripts: `seed-demo-flow.mjs`, `seed-custom-flow.mjs` (each accepts `--reset`).
- Do not add new dependencies without asking.
- No destructive git or file commands (`reset --hard`, `clean -fd`, `rm -rf`, force push) unless explicitly requested.
- Ask before changing `prisma/schema.prisma`. Schema changes must be coordinated with the JSONB payload validators in `lib/db/rows.ts`, and land as a Prisma migration (`prisma migrate dev`). Enum values are sticky (removal is hard) — get status vocabularies right at authoring time.
- Secrets and env values come only from `lib/config.ts`. Never hardcode them and never commit `.env`.
- Never edit `components/ui/` (shadcn primitives) unless the task explicitly requires it.

---

## 2. Frontend: React Clean Code

### 2.1 Server vs Client

- Server Components by default. Add `"use client"` only when you need state, effects, event handlers or browser APIs.
- Fetch initial data on the server and pass it down or hydrate it into TanStack Query.
- Client-side fetching, mutations and live data go through TanStack Query. Never use raw `useEffect` + `useState` + `fetch`.
- Never import anything from `lib/` into a client component. Server-only modules start with `import "server-only"`.

### 2.2 Component Decomposition

- One component per file. A file over ~200 lines, or with more than one exported component, is a refactor signal.
- A component does one thing. If you describe it with "and", split it.
- Extract in this order:
  1. Presentational subcomponents (pure JSX and props, no data fetching)
  2. Custom hooks (all stateful and data logic)
  3. Container components (compose hooks and presentational children)

```tsx
// Bad: data fetching, layout and rendering in one blob
export function NodePanel({ nodeId }: { nodeId: string }) {
  const [data, setData] = useState(null);
  useEffect(() => { fetch(`/api/nodes/${nodeId}`)... }, [nodeId]);
  // 200 lines of JSX
}

// Good: container delegates to a hook and small children
export function NodePanel({ nodeId }: { nodeId: string }) {
  const { node, isLoading } = useNode(nodeId);
  if (isLoading) return <NodePanelSkeleton />;
  return (
    <Panel>
      <NodePanelHeader node={node} />
      <NodePanelBody node={node} />
    </Panel>
  );
}
```

### 2.3 Directory Organization

```
components/
  <feature>/              # group by feature or domain, not by file type
    <Feature>.tsx         # top-level component
    components/           # subcomponents used only by this feature
    hooks/                # feature-local hooks (useThing.ts)
    utils/                # feature-local pure helpers
    constants/            # named files, e.g. constants/planConstants.ts
    types/                # named files, e.g. types/planTypes.ts
  ui/                     # shadcn primitives + reusable formFields; do not rename primitives
  shared/                 # generic custom components (see 2.4)
hooks/                    # shared cross-feature hooks (camelCase)
constants/                # shared app-wide constants (camelCase files)
types/                    # shared app-wide types (camelCase files)
modules/                  # domain modules with concrete types, schemas, utils, and components
lib/                      # backend and shared utilities (see section 3)
```

- Feature folders are uniform: `components/` for subcomponents, `hooks/` for hooks (`hooks/useThing.ts`), `utils/` for pure helpers, `constants/` and `types/` for domain values with **named module files** (not `index.ts` aggregators).
- Domain modules live in `modules/<domain>/` with separate concrete `types.ts`, `schemas.ts`, `utils.ts`, and `components/` files. Do not create catch-all module barrels.
- Feature-local helpers stay in the feature folder until a second consumer exists.
- **No barrel imports.** Do not import from `index.ts`, from a directory path that resolves to a barrel, or from `@/components/<feature>` without a concrete file. Import the defining module (e.g. `@/components/shared/Modal`, `@/lib/settings/settingsService`). Feature-internal code uses relative paths to the same concrete files.
- Cross-feature imports go directly to the owning module file, not through a re-export hub.

### 2.4 Generic Components Belong in `components/shared/`

A component is generic if it takes only generic props (`label`, `children`, `title`, `variant`) and has no domain types, API calls, feature constants or feature hooks.

- Litmus test: could it be dropped into another feature unchanged? If yes, it lives in `components/shared/`.
- Before creating a component in a feature folder, search `components/ui/` and `components/shared/`. Reuse an equivalent, or extend a near-equivalent with an optional prop.
- When a second feature needs a feature-local component, promote it to `components/shared/`, export it via a barrel, and update imports.
- Use domain-neutral names in shared locations (`Field`, `SectionHeader`), never feature-flavored ones (`IntegrationField`).
- Shared components follow the same standards: typed props, no hardcoded domain strings, stable-ref friendly.

### 2.5 Referential Stability (apply where it matters)

Memoize only when the value is passed to a `memo`'d child, used as a context value, or used as an effect dependency. Do not wrap everything by default.

- Hoist static object, array and function literals outside the component. This is free and always allowed.
- Wrap handlers in `useCallback` and objects in `useMemo` when they flow into one of the three cases above.
- Context provider values are a `useMemo`'d object, stable when state has not changed.
- Never create a callback or ref inside a `.map()` body. Extract a row component that takes primitives and stable callbacks.
- A `memo` component is useless if it receives unstable props, so fix the props first.
- If React Compiler is enabled in this repo, do not add manual memoization except where the compiler cannot reach.

```tsx
// Good: hoisted constants and stable handler passed to a memoized child
const PANEL_DEFAULTS = { width: 420, collapsible: true } as const;
const onSave = useCallback(() => save(id), [id]);
<MemoChild onSave={onSave} config={PANEL_DEFAULTS} />;
```

### 2.6 State and Effects

- Derive values during render instead of syncing them with `useEffect` (no state mirroring). Use a `key` reset if state must reset with a prop.
- `useEffect` is for synchronizing with external systems (network, DOM, subscriptions), not for transforming props.
- State that can be computed from other state must not exist.
- All hooks run unconditionally, before any early return.
- Never suppress `exhaustive-deps`. Fix the deps or restructure.

### 2.7 Constants Instead of Repeated Domain Strings

Domain values must come from named constants. Domain values are: status values, node types, storage keys, query keys, event and subject names, API error codes.

```ts
// constants/flow.ts
export const FLOW_STATUS = {
  IDLE: 'idle',
  RUNNING: 'running',
  DONE: 'done',
  FAILED: 'failed',
} as const;
export type FlowStatus = (typeof FLOW_STATUS)[keyof typeof FLOW_STATUS];
```

- Closed sets of values: `as const` object plus a derived union type. Use the object in code, never the raw value.
- Repeated literals: `constants/<domain>.ts` on the frontend; on the backend, a `constants/` folder with named files next to the owning service (`lib/engine/constants/` for engine-wide values, `<kind>/constants/<domain>.ts` per kind/feature). A class file stays pure (target-architecture §12): no module-level constants parked at its top or bottom.
- TanStack Query keys live in one `queryKeys` object so invalidation matches fetching.
- Grep before you type a domain string that likely exists elsewhere, and reuse its constant.
- **Exempt:** Tailwind class strings, aria-labels, log messages, test fixtures and test data. Repeated class strings should still be extracted into a `cn()` helper or a constant when it improves readability.

### 2.8 Loading, Error and Empty States

Every component that renders async data handles all three states.

- **Loading:** a skeleton that mirrors the final layout (same paddings, same element count). Never render nothing, and never use a bare spinner where the layout is known.
- **Error:** a message plus a retry action.
- **Empty:** an explicit empty state.
- With TanStack Query, check `isPending`/`isLoading`, `isError` and empty data explicitly.
- Distinguish `isLoading` from `isFetching`. Background refetches keep showing current data (use `placeholderData` or `keepPreviousData`), not a skeleton.
- Server Components use `loading.tsx` or Suspense boundaries with a skeleton fallback.
- Do not render the real component with undefined data and survive with `node?.title`. That causes flicker and broken partial UI.
- For lists and tables, render N skeleton rows matching the expected row shape.
- Spinners are only for indeterminate inline actions (button submit state, small icon refresh).
- Skeleton components live next to their real component. If reused across features, move them to `components/shared/`.

```tsx
export function NodePanelSkeleton() {
  return (
    <Panel>
      <Skeleton className="h-6 w-40" /> {/* header title */}
      <Skeleton className="h-4 w-full" /> {/* body lines */}
      <Skeleton className="h-4 w-2/3" />
    </Panel>
  );
}
```

### 2.9 Other Conventions

- File naming — component files match their export in PascalCase; everything else is lowercase:
  - Folders start lowercase: `components/flows/plan/masterPlanSection/`, never `plan-section/` or `PlanSection/`.
  - A component file is named after its export in PascalCase — `PlanView.tsx` exports `PlanView`, `MasterPlanSection.tsx` exports `MasterPlanSection`.
  - Component names (the exports) always start with a capital letter in PascalCase: `PlanView`, `PlanStepItem`.
  - Hook files are camelCase with the `use` prefix mirroring the hook name: `useExecutionPick.ts` exports `useExecutionPick`. Never `use-execution-pick.ts`.
  - Constants, types, utils, and **all other non-component modules** (including `lib/**` and scripts that are TS) use camelCase filenames (`constants/queryKeys.ts`, `lib/engine/flowEngine.ts`).
  - **Folders** under `components/`, `lib/`, and `hooks/` use camelCase (`templateEditor/`, `workflowGraph/`). Do not rename `components/ui/**` or Next.js `app/api/**` route segments (URL paths).
- Tailwind: follow existing utility patterns. Extract repeated class strings into a constant or `cn()`. Never create a new CSS file.
- **Casing** (enforced by `@typescript-eslint/naming-convention`): camelCase for variables, functions, methods and parameters; SCREAMING_SNAKE_CASE only for true compile-time constants (`const` domain objects and tuning values — a `let` in UPPER_CASE is a lint error); PascalCase for type-likes (classes, interfaces, types, enums). React components and Zod schemas are the sanctioned PascalCase `const` bindings; Next.js route exports (`GET`/`POST`/…) are the sanctioned UPPER_CASE functions. Leading underscores are allowed for intentionally-unused parameters.
- Accessibility: interactive elements need labels and keyboard handling. Use `button`, not `div` with `onClick`.
- No `any`. Use proper types, or `unknown` with narrowing as a last resort.
- No direct mutation of props or state.
- Replace large `switch` or `if` chains on string literals in JSX with lookup tables in `constants/`.
- **Early checks over nullish coalescing.** Do not hide missing data behind `??` fallbacks or `?.` chains. Validate with an explicit early return (guard clause) so the happy path stays flat and missing data fails loudly at the top of the function.

```ts
// Bad: fallback chain buries the missing-data case in the middle of the logic
export function getFlowTitle(flow: Flow | undefined) {
  return flow?.title ?? flow?.metadata?.label ?? UNTITLED_FLOW;
}

// Good: guard early, then work with a value you know exists
export function getFlowTitle(flow: Flow): string {
  if (!flow.title) {
    throw new FlowError(`Flow ${flow.id} has no title`);
  }
  return flow.title;
}
```

- Legitimate uses of `??` remain: default UI config values, module-level constants, and places where an empty value is genuinely expected and valid — not as a catch-all for data that should exist.

### 2.10 Fix Bad Practices in Touched Code

When your task touches a file, fix violations of this section in the lines you touch. For anything larger or outside your task, do not fix it silently: flag it in the PR description.

| Bad practice                                                 | Fix                                                   |
| ------------------------------------------------------------ | ----------------------------------------------------- |
| Inline object, array or function props to memoized children  | `useCallback`, `useMemo` or hoist                     |
| `useEffect` copying props into state                         | Derive during render, or `key` reset                  |
| Missing or suppressed deps                                   | Fix deps, restructure if it causes loops              |
| `any` types                                                  | Proper types                                          |
| Computable state stored as state                             | Derive it                                             |
| Magic strings or numbers                                     | Named constants                                       |
| Data fetching in leaf components                             | Lift to hook or container, use TanStack Query         |
| Hooks or browser APIs in a non-`"use client"` file           | Add directive or split server and client              |
| Conditional hooks or hooks after early returns               | Reorder                                               |
| `??` / `?.` fallbacks hiding missing data                    | Early guard clause, fail loudly (see 2.9)             |
| Barrel or `index.ts` re-export imports                       | Import the concrete defining module                   |
| Hand-rolled labeled input, help text, or inline-error layout | Use the matching `components/ui/formFields` component |

### 2.11 Reusable Form Fields

- Standard form controls live in `components/ui/formFields/`. Import the concrete field module (`TextField`, `NumberField`, `BooleanField`, `ObjectField`, `ArrayField`, `SelectField`, `FormField`, or `FormFieldRenderer`); do not add a barrel.
- When touching a form, replace hand-rolled label/control/description/error markup with the matching shared field. Keep domain-specific badges, keys, and validation in the feature adapter.
- Add new renderer-backed input types as field modules, extend the shared types/a11y helper and `constants/formFieldTypes.ts` (exposed through `formFields/constants/fieldTypes.ts`), then add a case in `FormFieldRenderer`. Feature adapters select `fieldType` instead of maintaining their own switch or renderer map; standalone controls such as `SelectField` can be used directly.

---

## 3. Backend: Object-Oriented Services

Stateful and domain logic in `app/api/**` and `lib/**` uses classes. Pure, stateless helpers (`format.ts`, `utils.ts`) may stay as functions.

### 3.1 Class-Based Services

- Each domain concept is a class with one responsibility: `FlowEngine`, `FlowPoller`, `WorktreeManager`, `SecretStore`.
- Dependencies (db handle, config, clients) are constructor-injected private fields.
- No module-level mutable singletons. Services are constructor-injected from the composition roots in `lib/composition/` (§3.3); genuinely process-bound state pins through `pinnedProcessService` (`lib/composition/processServices.ts`).

```ts
// Bad: loose functions and module-level mutable state
let cache = new Map();
export function getFlow(id: string) { ... }

// Good: encapsulated class
export class FlowService {
  constructor(
    private readonly db: Database,
    private readonly cache: FlowCache,
  ) {}

  get(id: FlowId): Flow { ... }
  create(input: CreateFlowInput): FlowId { ... }
}
```

### 3.2 Conventions

- **Encapsulation:** private and readonly fields. Expose behavior methods, not raw data.
- **Composition over inheritance.** Use `abstract` base classes only for genuine shared polymorphic behavior (see `lib/engine/nodes/shared`).
- **Interfaces for boundaries:** one interface per external port (task providers, node registry, git host integrations). Depend on the interface. Follow the patterns in `lib/engine/tasks/task-provider.ts` and `lib/engine/ports/`.
- **Registries over type-string `switch`:** new node and task kinds register into `lib/engine/nodes/registry.ts` and `lib/engine/tasks/registry.ts` instead of adding branches.
- **One class per file**, named after the class in camelCase (`flowPoller.ts` exports `FlowPoller`). Pure helpers: camelCase module names (`readCappedBody.ts`).
- **Every multi-row write is one Prisma transaction** (`$transaction`): the callback may `await` DB work only — async I/O (git, HTTP, agent calls) runs before or after, never inside. External-I/O sequences journal through the `jobs` table (write-ahead enqueue → atomic claim → terminal). Recipe: [`docs/coding-patterns.md`](docs/coding-patterns.md) §3.5.
- **Errors:** throw typed error classes. Routes catch them and map to HTTP responses.
- **Thin route handlers:** `app/api/**/route.ts` only parses and validates input, calls a service method, and serializes the response. No business logic.
- **Node prompt templates live with the node def:** a node's `PromptTemplate` is authored in its own folder (`lib/engine/nodes/kinds/<node>/promptTemplate.ts`) and merely registered into `DEFAULT_PROMPT_TEMPLATES` by `lib/engine/prompts/promptDefaults.ts` — `promptDefaults` is the registry, not the author. Engine-authored behavioral text goes in locked `contract`/`data` blocks, never as a user-style "Rules" list — the editable body may already carry developer rules.
- Repeated domain values live in `constants/` named files (see 2.7) — not as module-level constants inside a class file.

### 3.3 Runtime and Server Boundaries

- `lib/` is server-only. Never import it from client components.
- Postgres via Prisma. API routes that touch the DB must use the Node runtime, never Edge. Services are constructor-injected from the composition roots in `lib/composition/`: the request container (`container.ts`, stateless services), the engine wiring (`engineParts`), and the process-services container (`processServices.ts` — the only home for genuinely process-bound in-memory state, pinned via `pinnedProcessService`). The DB client (`lib/db/prismaClient.ts`) is the only singleton; never invent other globalThis pinning.

### 3.4 Validation

- Validate all external input (request bodies, query params, env) at the boundary with Zod.
- Schemas live next to the service or route that owns them, or in `lib/schemas/` when shared.
- Infer types from schemas (`z.infer`) instead of duplicating them.
- No non-null `!` assertions on possibly-missing data. Validate instead.

### 3.5 Migrating Legacy Functional Code

When your task touches an existing function-based module in `lib/`:

- Module-level mutable state: convert to a class with instance fields.
- A cohesive set of 3 or more related functions: group into a service class.
- Small pure utilities: may stay functional.
- Refactor only what your task touches. No drive-by rewrites.

---

## 4. Workflow Rules

1. **Read before writing.** Check how neighboring files solve the same problem and follow existing patterns over generic preferences.
2. **TypeScript strict.** No `any`, no `!` on possibly-missing data.
3. **Keep diffs focused.** No unrelated reformatting or renames. Fix violations only in code your task touches (see 2.10), and flag the rest in the PR description.
4. **Finish with the Definition of Done** in section 0.
5. **Follow the recipes in [`docs/coding-patterns.md`](docs/coding-patterns.md)** (route handlers, typed errors, transactions, node claims, query options, mutations). Open review work is tracked as ordered tasks in [`docs/review-tasks/`](docs/review-tasks/README.md).
6. **Current flow only.** Do not add shims, normalizers or fallbacks for legacy or deprecated flows or data shapes. Delete them instead.

---

## 5. Automate With Lint

Prefer failing lint over prose. These should be enforced by ESLint where possible, so agents get immediate feedback:

- `react-hooks/exhaustive-deps` as error
- `@typescript-eslint/no-explicit-any` and `@typescript-eslint/no-non-null-assertion`
- `import/no-restricted-paths` for cross-feature deep imports, `lib/` imports from client code, and custom code inside `components/ui/`
- A restricted-syntax or duplicate-string rule scoped to the domain constants in `constants/`
