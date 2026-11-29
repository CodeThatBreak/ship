import { describe, expect, it } from "vitest";
import type { ChangeRequest, Pipeline } from "../../../ports/gitHost";
import { classifyHeadPipeline, invalidateWatchedIdForHead, shouldDeferPipelineTrigger } from "./pipelineHead";

const cr = (sha: string, headId?: number): ChangeRequest => ({
  id: "1",
  number: 1,
  title: "t",
  state: "opened",
  webUrl: "u",
  sourceBranch: "b",
  targetBranch: "main",
  sha,
  headPipeline: headId ? { id: headId, status: "pending", webUrl: "u" } : null,
  projectId: 1,
});

const pipe = (id: number, sha: string, status = "running"): Pipeline => ({
  id,
  status,
  ref: "b",
  sha,
  webUrl: "u",
});

describe("classifyHeadPipeline", () => {
  it("returns error when the change request fetch failed", () => {
    expect(classifyHeadPipeline(null, true, null, false)).toEqual({ kind: "error" });
  });

  it("returns none when the MR has no head pipeline — the CR state rides along", () => {
    expect(classifyHeadPipeline(cr("abc"), false, null, false)).toEqual({
      kind: "none",
      mrState: "opened",
    });
  });

  it("returns error when the pipeline fetch failed — no mrState on error", () => {
    expect(classifyHeadPipeline(cr("abc", 9), false, null, true)).toEqual({ kind: "error" });
  });

  it("returns stale when pipeline sha does not match the MR head — the CR state rides along", () => {
    expect(classifyHeadPipeline(cr("new", 9), false, pipe(9, "old"), false)).toEqual({
      kind: "stale",
      mrState: "opened",
    });
  });

  it("returns ok when pipeline matches MR head — the CR state rides along", () => {
    const p = pipe(9, "same");
    expect(classifyHeadPipeline(cr("same", 9), false, p, false)).toEqual({
      kind: "ok",
      pipe: p,
      mrState: "opened",
    });
  });

  it("carries a merged MR's raw state on the ok lookup (the G4 release input)", () => {
    const merged = { ...cr("same", 9), state: "merged" };
    expect(classifyHeadPipeline(merged, false, pipe(9, "same"), false)).toMatchObject({
      kind: "ok",
      mrState: "merged",
    });
  });

  it("carries no mrState when no CR was fetched (defensive null-CR call)", () => {
    expect(classifyHeadPipeline(null, false, null, false)).toEqual({ kind: "none", mrState: null });
  });
});

describe("invalidateWatchedIdForHead", () => {
  it.each(["none", "stale", "error"] as const)("clears a watched id for a %s head", (kind) => {
    const progress = { watchedId: 7 };
    const lookup = kind === "error" ? { kind } : { kind, mrState: "opened" };
    expect(invalidateWatchedIdForHead(lookup, progress)).toBe(true);
    expect(progress.watchedId).toBeNull();
  });

  it("keeps a current head and avoids persisting an already-empty id", () => {
    const current = { watchedId: 7 };
    const empty = { watchedId: null };
    expect(invalidateWatchedIdForHead(
      { kind: "ok", pipe: pipe(7, "sha"), mrState: "opened" },
      current,
    )).toBe(false);
    expect(current.watchedId).toBe(7);
    expect(invalidateWatchedIdForHead({ kind: "none", mrState: "opened" }, empty)).toBe(false);
  });
});

describe("shouldDeferPipelineTrigger", () => {
  it("defers on API error and during post-fix grace", () => {
    expect(shouldDeferPipelineTrigger({ kind: "error" }, false)).toBe(true);
    expect(shouldDeferPipelineTrigger({ kind: "none", mrState: null }, true)).toBe(true);
    expect(shouldDeferPipelineTrigger({ kind: "none", mrState: null }, false)).toBe(false);
  });
});
