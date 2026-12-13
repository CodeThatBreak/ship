import 'server-only';

import { db } from '../../db/app';
import { moduleLogger } from '../../logging/logger';

const logger = moduleLogger('stream-buffer');

type TextBuf = {
  /** Uncapped accumulation before the first cap breach */
  content: string;
  head: string;
  tail: string;
  omitted: number;
  timer: NodeJS.Timeout | null;
};

/**
 * Buffers thinking/assistant deltas and flushes them to the event feed at a
 * fixed cadence, head/tail-capped, so long streams don't flood the DB.
 */
export class StreamBuffer {
  private static readonly FLUSH_MS = 1500;
  private static readonly THINKING_CAP = 4000;
  private static readonly ASSISTANT_CAP = 20000;

  private readonly bufs: Record<'thinking' | 'assistant', TextBuf> = {
    thinking: { content: '', head: '', tail: '', omitted: 0, timer: null },
    assistant: { content: '', head: '', tail: '', omitted: 0, timer: null },
  };

  /** One write per kind at a time; pushes keep buffering meanwhile. */
  private readonly writing: Record<'thinking' | 'assistant', boolean> = {
    thinking: false,
    assistant: false,
  };

  constructor(
    private readonly flowId: string,
    private readonly nodeId: string,
    private readonly runId: string
  ) {}

  private static capFor(kind: 'thinking' | 'assistant'): number {
    return kind === 'thinking' ? StreamBuffer.THINKING_CAP : StreamBuffer.ASSISTANT_CAP;
  }

  private static appendDelta(b: TextBuf, delta: string, cap: number): void {
    if (b.omitted === 0) {
      b.content += delta;
      if (b.content.length <= cap) return;
      const headLen = Math.floor(cap / 2);
      const tailLen = cap - headLen;
      b.head = b.content.slice(0, headLen);
      b.tail = b.content.slice(-tailLen);
      b.omitted = b.content.length - cap;
      b.content = '';
      return;
    }
    b.omitted += delta.length;
    b.tail += delta;
    const total = b.head.length + b.tail.length;
    if (total > cap) {
      b.head = b.head.slice(total - cap);
    }
  }

  private static textOf(b: TextBuf): string {
    if (b.omitted === 0) return b.content;
    return b.head + `\n… [${b.omitted.toLocaleString()} chars omitted] …\n` + b.tail;
  }

  private flush(kind: 'thinking' | 'assistant'): void {
    const b = this.bufs[kind];
    if (b.timer) {
      clearTimeout(b.timer);
      b.timer = null;
    }
    // a write in flight owns the text it took; the rest stays buffered and is
    // flushed by the write's completion (order preserved)
    if (this.writing[kind]) return;
    const text = StreamBuffer.textOf(b);
    if (!text) return;
    const unwritten: Omit<TextBuf, 'timer'> = {
      content: b.content,
      head: b.head,
      tail: b.tail,
      omitted: b.omitted,
    };
    b.content = '';
    b.head = '';
    b.tail = '';
    b.omitted = 0;
    this.writing[kind] = true;
    void this.write(kind, b, text, unwritten);
  }

  /**
   * Write one flushed chunk. Never rejects: on failure the text is put back
   * ahead of anything buffered since, and a retry is scheduled.
   */
  private async write(
    kind: 'thinking' | 'assistant',
    b: TextBuf,
    text: string,
    unwritten: Omit<TextBuf, 'timer'>
  ): Promise<void> {
    let failed = false;
    try {
      await db.emitEvent(this.flowId, this.nodeId, kind, text, { run_id: this.runId });
    } catch (e: unknown) {
      failed = true;
      StreamBuffer.restore(b, unwritten);
      if (!b.timer) b.timer = setTimeout(() => this.flush(kind), StreamBuffer.FLUSH_MS);
      logger.warn({ err: e, flowId: this.flowId, nodeId: this.nodeId, runId: this.runId, kind }, 'event write failed');
    } finally {
      this.writing[kind] = false;
      // text pushed while the write was in flight still needs a flush
      if (!failed && StreamBuffer.textOf(b)) this.flush(kind);
    }
  }

  /** Put an unwritten chunk back in front of the buffer, preserving order. */
  private static restore(b: TextBuf, unwritten: Omit<TextBuf, 'timer'>): void {
    const pending = StreamBuffer.textOf(b);
    if (!pending) {
      b.content = unwritten.content;
      b.head = unwritten.head;
      b.tail = unwritten.tail;
      b.omitted = unwritten.omitted;
      return;
    }
    b.content = StreamBuffer.textOf({ ...unwritten, timer: null }) + pending;
    b.head = '';
    b.tail = '';
    b.omitted = 0;
  }

  push(kind: 'thinking' | 'assistant', delta: string): void {
    const b = this.bufs[kind];
    StreamBuffer.appendDelta(b, delta, StreamBuffer.capFor(kind));
    if (!b.timer) b.timer = setTimeout(() => this.flush(kind), StreamBuffer.FLUSH_MS);
  }

  /** Flush buffered text before a tool event so the feed stays in order. */
  flushBeforeTool(): void {
    this.flushAll();
  }

  flushAll(): void {
    this.flush('thinking');
    this.flush('assistant');
  }
}
