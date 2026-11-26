import { Skeleton } from "@/components/ui/skeleton";
import { GRAPH_SURFACE_STYLE } from "./graphSurface";
import { H, W } from "./graphLayout";

/** Fixed height floor so resolving the DAG never shifts the workspace. */
export const GRAPH_SKELETON_HEIGHT = 132;

export default function WorkflowGraphSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading workflow graph"
      className="relative w-full overflow-hidden rounded-xl"
      style={{ height: GRAPH_SKELETON_HEIGHT, ...GRAPH_SURFACE_STYLE }}
    >
      <div className="absolute inset-0 flex items-center gap-10 px-5">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton
            key={index}
            className="shrink-0 rounded-xl border border-border/70 bg-card/70"
            style={{ width: W, height: H }}
          />
        ))}
      </div>
    </div>
  );
}
