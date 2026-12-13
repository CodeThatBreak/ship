/**
 * Client-side grouping for the activity feed (Phase 1B/1C).
 *
 * Events arrive ordered by (createdAt, id). We group them into run sections —
 * one per agent run — and within each section, coalesce consecutive same-type
 * events (thinking/assistant) into merged cards and pair tool_call start/finish
 * events into single invocation rows.
 *
 * Coded rows (constants/eventCodes.ts) classify by their `code` column: run
 * sections open on `agent_run.started` and close on `agent_run.finished`
 * (errored rows close through the `type === 'error'` branch). Activity
 * grouping reads the validated `activityGroup` column first. Pre-code rows
 * (`code == null`) keep the legacy fallbacks: `data.run_id` plus node +
 * contiguity + a <30s gap heuristic, /started/–/finished/ message regexes
 * for section boundaries, and the `data.activityGroup` stamp to force
 * otherwise loose events into one named section regardless of gaps.
 */

import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP, ACTIVITY_SECTION_LABEL, FLOW_EVENT_TYPE, type ActivityGroup } from '@/constants/events';

export interface FeedEvent {
  id: string;
  flowId: string;
  nodeId: string | null;
  type: string;
  message: string | null;
  /** event payload — Prisma JSONB, already parsed by the row validator */
  data: Record<string, unknown> | null;
  createdAt: string;
  /**
   * New typed columns (docs/plans/event-codes-plan.md) — the wire returns full
   * rows, but the fields stay optional so pre-code rows and partial fixtures
   * read as `undefined`, which `== null` consumers treat the same as null.
   */
  code?: string | null;
  correlationId?: string | null;
  attemptId?: string | null;
  activityGroup?: string | null;
}

const eventString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const eventNumber = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

const eventBoolean = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);

const eventPayloadString = (value: unknown): string | undefined => {
  if (value == null) return undefined;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
};

export interface ToolCall {
  key: string; // callId or synthesized
  name: string;
  status: string;
  args?: string;
  result?: string;
  durationMs?: number;
  events: FeedEvent[]; // raw rows (start + finish)
}

export interface FeedGroup {
  key: string;
  // Derived from the FLOW_EVENT_TYPE mirror of EVENT_KIND (T36) — the feed
  // coalesces exactly these three stream kinds.
  kind: typeof FLOW_EVENT_TYPE.THINKING | typeof FLOW_EVENT_TYPE.ASSISTANT | typeof FLOW_EVENT_TYPE.STATUS;
  text: string; // joined
  events: FeedEvent[];
  lastAt: string;
}

export type FeedItem =
  { kind: 'group'; group: FeedGroup } | { kind: 'tool'; tool: ToolCall } | { kind: 'event'; event: FeedEvent }; // lifecycle / error / pipeline etc.

export interface RunSection {
  key: string; // run_id or synthetic
  runId?: string;
  nodeId?: string | null;
  nodeKey?: string;
  label: string; // "plan", "build refine", …
  mode?: string;
  startedAt?: string;
  active: boolean;
  finished?: { durationMs?: number; tokens?: number; cost?: number; estimated?: boolean; model?: string };
  items: FeedItem[];
}

/** Groups a flat, ordered event list into run sections for the activity feed. */
export class EventGrouper {
  /** Consecutive events further apart than this start a new group/section. */
  static readonly GAP_MS = 30_000;

  private readonly parsedData = new WeakMap<FeedEvent, Record<string, unknown>>();
  private readonly nodeKeys = new WeakMap<FeedEvent, string | undefined>();

  private parseData(e: FeedEvent): Record<string, unknown> {
    if (this.parsedData.has(e)) return this.parsedData.get(e) ?? {};
    const data = e.data ?? {};
    this.parsedData.set(e, data);
    return data;
  }

  private nodeKeyOf(e: FeedEvent, nodeKeysByNodeId?: Map<string, string>): string | undefined {
    if (this.nodeKeys.has(e)) return this.nodeKeys.get(e);
    const key = e.nodeId ? nodeKeysByNodeId?.get(e.nodeId) : undefined;
    this.nodeKeys.set(e, key);
    return key;
  }

  private isStreamType(t: string): boolean {
    return t === FLOW_EVENT_TYPE.THINKING || t === FLOW_EVENT_TYPE.ASSISTANT || t === FLOW_EVENT_TYPE.STATUS;
  }

  /** Best-effort run identity for an event row. */
  private runIdOf(e: FeedEvent): string | undefined {
    const d = this.parseData(e);
    const runId = d.run_id ?? d.runId;
    return typeof runId === 'string' ? runId : undefined;
  }

  /** Emitter-declared activity group, when it is one the feed knows about. */
  private activityGroupOf(e: FeedEvent): ActivityGroup | undefined {
    // Column-first (docs/plans/event-codes-plan.md): the validated
    // `activityGroup` column wins; the `data.activityGroup` stamp is the
    // pre-migration read-only fallback.
    const column = Object.values(ACTIVITY_GROUP).find(group => group === e.activityGroup);
    if (column) return column;
    // legacy: pre-code rows only — the group stamp lived in the JSONB payload
    // before the column existed, so coded rows never read it back.
    if (e.code != null) return undefined;
    const raw = this.parseData(e).activityGroup;
    return typeof raw === 'string' ? Object.values(ACTIVITY_GROUP).find(group => group === raw) : undefined;
  }

  /** Group ordered events into run sections. */
  group(events: FeedEvent[], nodeKeysByNodeId?: Map<string, string>): RunSection[] {
    const sections: RunSection[] = [];
    let current: RunSection | null = null;

    const closeCurrent = () => {
      current = null;
    };

    for (const raw of events) {
      const e = raw;
      const d = this.parseData(e);
      const nodeKey = this.nodeKeyOf(e, nodeKeysByNodeId);
      const runId = this.runIdOf(e);

      // ── emitter-declared activity groups ───────────────────────────────
      // One stable section per group + node. Worktree setup and creation can
      // be minutes apart (git worktree add + deps copy), so the generic
      // node/contiguity/gap heuristic would otherwise show two "<node>
      // activity" blocks for what is a single piece of work.
      const activityGroup = this.activityGroupOf(e);
      if (activityGroup) {
        const key = `activity_${activityGroup}_${e.nodeId ?? 'flow'}`;
        let section = sections.find(s => s.key === key);
        if (!section) {
          section = {
            key,
            nodeId: e.nodeId,
            nodeKey: eventString(d.nodeKey) ?? nodeKey,
            label: ACTIVITY_SECTION_LABEL[activityGroup],
            startedAt: e.createdAt,
            active: false,
            items: [],
          };
          sections.push(section);
        }
        this.addToSection(section, e);
        continue;
      }

      // ── section boundaries ─────────────────────────────────────────────
      // Code-first classification; the message regexes are kept inline as the
      // fallback for pre-code rows (docs/plans/event-codes-plan.md).
      const startMatch =
        e.code === EVENT_CODE.AGENT_RUN_STARTED ||
        // legacy: pre-code rows only
        (e.code == null && e.type === FLOW_EVENT_TYPE.LIFECYCLE && /started/.test(e.message ?? ''));
      if (startMatch && runId) {
        closeCurrent();
        const section: RunSection = {
          key: runId,
          runId,
          nodeId: e.nodeId,
          nodeKey,
          label: (e.message ?? '').replace(/\s*started.*$/, ''),
          mode: eventString(d.mode),
          startedAt: e.createdAt,
          active: true,
          items: [],
        };
        current = section;
        sections.push(section);
        continue;
      }

      // attach to current run section when possible
      if (runId && current?.runId === runId) {
        this.addToSection(current, e);
        // legacy: pre-code rows only — coded rows close on
        // `agent_run.finished`; `agent_run.errored` rows are type `error` and
        // close through the separate error branch below.
        const finishMatch =
          e.code === EVENT_CODE.AGENT_RUN_FINISHED ||
          (e.code == null && e.type === FLOW_EVENT_TYPE.LIFECYCLE && /finished/.test(e.message ?? ''));
        if (finishMatch) {
          current.active = false;
          current.finished = {
            durationMs: eventNumber(d.durationMs),
            tokens: eventNumber(d.tokens),
            cost: eventNumber(d.cost),
            estimated: eventBoolean(d.estimated),
            model: eventString(d.model),
          };
          closeCurrent();
          current = null;
        } else if (e.type === FLOW_EVENT_TYPE.ERROR) {
          current.active = false;
          closeCurrent();
          current = null;
        }
        continue;
      }
      if (runId) {
        // event belongs to a run we didn't see the start of (page loaded mid-run
        // with a limited backlog, or start row fell outside the 500-event window)
        const existing = sections.find(s => s.runId === runId && s.active);
        if (existing) {
          this.addToSection(existing, e);
          continue;
        }
        current = {
          key: runId,
          runId,
          nodeId: e.nodeId,
          nodeKey,
          label: nodeKey ?? 'run',
          startedAt: e.createdAt,
          active: true,
          items: [],
        };
        sections.push(current);
        this.addToSection(current, e);
        continue;
      }

      // legacy rows without run_id: fold into the current section if it's the
      // same node and within the gap window, else a loose section
      const ts = Date.parse(e.createdAt);
      const last = current?.items.length ? this.lastEvent(current)?.createdAt : current?.startedAt;
      const lastTs = last ? Date.parse(last) : 0;
      if (current && e.nodeId === current.nodeId && ts - lastTs < EventGrouper.GAP_MS) {
        this.addToSection(current, e);
        continue;
      }
      closeCurrent();
      current = {
        key: `loose_${e.id}`,
        nodeId: e.nodeId,
        nodeKey,
        label: nodeKey ? `${nodeKey} activity` : 'flow activity',
        startedAt: e.createdAt,
        active: false,
        items: [],
      };
      sections.push(current);
      this.addToSection(current, e);
    }
    closeCurrent();
    return sections;
  }

  private lastEvent(s: RunSection): FeedEvent | undefined {
    for (let i = s.items.length - 1; i >= 0; i--) {
      const it = s.items[i];
      if (it.kind === 'event') return it.event;
      if (it.kind === 'group') return it.group.events[it.group.events.length - 1];
      if (it.kind === 'tool') return it.tool.events[it.tool.events.length - 1];
    }
    return undefined;
  }

  private addToSection(s: RunSection, e: FeedEvent): void {
    const d = this.parseData(e);
    if (this.isStreamType(e.type)) {
      const last = s.items[s.items.length - 1];
      const ts = Date.parse(e.createdAt);
      if (
        last?.kind === 'group' &&
        last.group.kind === e.type &&
        ts - Date.parse(last.group.lastAt) < EventGrouper.GAP_MS
      ) {
        last.group.text += e.type === FLOW_EVENT_TYPE.STATUS ? `\n${e.message}` : (e.message ?? '');
        last.group.events.push(e);
        last.group.lastAt = e.createdAt;
      } else {
        s.items.push({
          kind: 'group',
          group: {
            key: e.id,
            kind: e.type as FeedGroup['kind'],
            text: e.message ?? '',
            events: [e],
            lastAt: e.createdAt,
          },
        });
      }
      return;
    }
    if (e.type === FLOW_EVENT_TYPE.TOOL) {
      const callIdRaw = d.callId ?? d.call_id;
      const callId = eventString(callIdRaw);
      if (callId) {
        // pair with an existing invocation row (same callId) in this section
        for (let i = s.items.length - 1; i >= 0; i--) {
          const it = s.items[i];
          if (it.kind === 'tool' && it.tool.key === callId) {
            it.tool.events.push(e);
            it.tool.status = eventString(d.status) ?? it.tool.status;
            const args = eventPayloadString(d.args);
            if (args != null) it.tool.args = args;
            const result = eventPayloadString(d.result);
            if (result != null) it.tool.result = result;
            const durationMs = eventNumber(d.durationMs);
            if (durationMs != null) it.tool.durationMs = durationMs;
            return;
          }
        }
        s.items.push({
          kind: 'tool',
          tool: {
            key: callId,
            name: eventString(d.name) ?? (e.message ?? 'tool').split(':')[0],
            status: eventString(d.status) ?? 'started',
            args: eventPayloadString(d.args),
            result: eventPayloadString(d.result),
            durationMs: eventNumber(d.durationMs),
            events: [e],
          },
        });
        return;
      }
      // legacy tool row (no callId) — keep as standalone invocation
      s.items.push({
        kind: 'tool',
        tool: {
          key: e.id,
          name: (e.message ?? 'tool').split(':')[0],
          status: (e.message ?? '').split(':')[1]?.trim() || 'started',
          args: eventPayloadString(d.args),
          events: [e],
        },
      });
      return;
    }
    s.items.push({ kind: 'event', event: e });
  }
}

export const eventGrouper = new EventGrouper();

/**
 * Flow-level events (nodeId = null) are emitted for the whole flow even though
 * most of them concern a single stage. Emitters that know the owning node
 * stamp it into the event data at emit time (§3.3) — no message-text guessing
 * here. Returns null for generic events (infra errors and the like) that every
 * tab should still see.
 */
export function flowEventNodeKeys(e: FeedEvent): string[] | null {
  if (e.nodeId != null) return null; // node-scoped — already filtered by the caller

  const data = e.data ?? {};
  const nodeKey = data.nodeKey;
  return typeof nodeKey === 'string' && nodeKey ? [nodeKey] : null;
}
