import 'server-only';

/** A claimed job's handler exceeded its supervision budget in the sweep. The
 *  handler promise is abandoned (JS cannot cancel it); the job is failed
 *  through the fenced `fail` path and any late writes from the orphaned
 *  handler lose the attempt fence, so they cannot overwrite the newer claim. */
export class JobHandlerTimeoutError extends Error {
  constructor(
    readonly jobId: string,
    readonly timeoutMs: number
  ) {
    super(`job ${jobId} handler timed out after ${timeoutMs}ms`);
    this.name = new.target.name;
  }
}
