import { describe, expect, it } from "vitest";
import { layout, W } from "@/components/flows/workflowGraph/graphLayout";

const widthOf = (graph: ReturnType<typeof layout>, keys: string[]) =>
  Math.max(...keys.map((key) => graph.node(key).x)) + W / 2 + 16;

describe("workflow graph layout", () => {
  it("lays out only edges whose endpoints exist in the node key set", () => {
    const keys = ["a", "b", "c"];
    const edges: [string, string, string][] = [
      ["a", "b", "forward"],
      ["b", "missing", "forward"],
      ["ghost", "a", "forward"],
    ];
    const graph = layout(keys, edges);

    expect(graph.hasEdge("a", "b")).toBe(true);
    expect(graph.hasEdge("b", "missing")).toBe(false);
    expect(graph.hasEdge("ghost", "a")).toBe(false);
  });

  it("returns stable positions for the same topology", () => {
    const keys = ["start", "end"];
    const edges: [string, string, string][] = [["start", "end", "forward"]];
    const first = layout(keys, edges);
    const second = layout(keys, edges);

    expect(first.node("start")).toEqual(second.node("start"));
    expect(first.node("end")).toEqual(second.node("end"));
  });

  it("expands rank spacing to fill the available surface width", () => {
    const keys = ["start", "plan", "build"];
    const edges: [string, string, string][] = [
      ["start", "plan", "next"],
      ["plan", "build", "next"],
    ];
    const compact = layout(keys, edges);
    const full = layout(keys, edges, 1_200);

    expect(widthOf(full, keys)).toBeCloseTo(1_200, 0);
    expect(widthOf(full, keys)).toBeGreaterThan(widthOf(compact, keys));
    expect(full.node("start").y).toBe(compact.node("start").y);
  });

  it("keeps parallel branches on separate rows at full width", () => {
    const keys = ["start", "left", "right", "merge"];
    const edges: [string, string, string][] = [
      ["start", "left", "next"],
      ["start", "right", "next"],
      ["left", "merge", "next"],
      ["right", "merge", "next"],
    ];
    const graph = layout(keys, edges, 1_000);

    expect(graph.node("left").y).not.toBe(graph.node("right").y);
    expect(graph.node("merge").x).toBeGreaterThan(graph.node("left").x);
    expect(widthOf(graph, keys)).toBeCloseTo(1_000, 0);
  });

  it("centers a single-rank graph on a wider surface", () => {
    const graph = layout(["solo"], [], 600);

    expect(graph.node("solo").x).toBe(300);
  });
});
