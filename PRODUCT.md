# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual developers taking an assigned software task through planning, implementation, CI, review, and comment resolution. They use DevFlow to direct agents, inspect work, approve consequential handoffs, and reuse workflows rather than manually coordinate every SDLC step.

## Product Purpose

DevFlow turns repeatable software-delivery work into reusable, executable workflows. It gives an individual developer one place to start from task context, run AI-assisted planning and implementation, pass through CI and review, and resolve feedback.

Success means a developer can apply a reusable workflow to a task, retain control at approval gates, and carry the work toward a reviewed, CI-clean merge request without reconstructing context across disconnected tools.

## Positioning

DevFlow's mechanism is durable workflow orchestration: reusable graph templates combine task context, AI agents, GitLab CI and review, human approvals, waits, decisions, HTTP calls, and scripts. The visual builder and YAML describe the same executable workflow, while each running flow snapshots its template so later edits do not alter work in flight.

## Operating Context

- A developer starts from assigned tasks, currently imported from Jira or another registered task provider.
- They choose a repository, workflow template, and execution mode before starting a flow.
- Cursor agents can run on cloud infrastructure or against a local checkout; follow-up work preserves the relevant agent session or workspace context.
- The operator works primarily from a single flow screen containing the workflow graph, selected node's work, diff and review surfaces, and a unified activity timeline.
- GitLab supplies branches, merge requests, pipelines, and review comments. Webhooks or polling keep execution state current.
- The product runs as a Next.js web application backed by Postgres and a separate worker process for timers, polling, recovery, and other time-driven work.

## Capabilities and Constraints

Confirmed capabilities:

- Built-in SDLC workflow from task to plan, build, merge request, CI gate, AI review, and comment resolution.
- Reusable templates with a visual graph builder and YAML import/export.
- Built-in and authored node kinds, including agent, decision, HTTP, and script nodes.
- Durable execution with approvals, retries, cancellation, waits, schedules, webhook triggers, and recovery.
- In-screen diffs, editable plan checklists, run activity, chat with node agents, and review-comment resolution.

Binding constraints confirmed by the user:

- Preserve the single-screen flow cockpit as the primary operating surface.
- Support both local and cloud agent execution.
- Keep explicit human approval gates in the workflow.
- Keep YAML flow templates alongside visual authoring.

Open decisions:

- Whether self-hosted GitLab and multi-instance support are permanent product requirements or current implementation priorities.
- Which task providers beyond Jira are required for the product's durable positioning.
- The target accessibility standard and any product-specific accessibility commitments.
- Whether templates are primarily an individual-developer capability or also a team-administration surface.

## Brand Commitments

The existing product name is **DevFlow**. No binding tone-of-voice, logo, visual identity, or brand-reference requirements were confirmed.

## Evidence on Hand

- Product and usage documentation: `README.md`.
- Runnable demonstration data: `scripts/seed-demo-flow.mjs` and `scripts/seed-custom-flow.mjs`.
- Example workflow definitions: `docs/flow-templates/`.
- Working product surfaces: task workspace, flow list and cockpit, template gallery and builder, template nodes, and settings.
- No customer logos, testimonials, case studies, external benchmarks, or usage metrics were found in the repository. Future work must not fabricate them.

## Product Principles

1. Make repeatable engineering work reusable before making it more configurable.
2. Keep humans in control at approval points while automating durable, observable execution between them.
3. Let developers choose local or cloud agent execution without changing the underlying workflow model.
4. Keep task context, execution activity, intervention, and review state together in the flow cockpit.
5. Treat visual editing and YAML as two authoring surfaces for the same executable workflow truth.
