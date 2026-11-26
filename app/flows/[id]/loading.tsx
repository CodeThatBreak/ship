import { Skeleton } from "@/components/ui/skeleton";
import WorkflowGraphSkeleton from "@/components/flows/workflowGraph/WorkflowGraphSkeleton";

/** Mirrors the run header, original DAG strip, and node workspace. */
export default function FlowLoading() {
  return (
    <main aria-busy="true" className="flex h-dvh flex-col overflow-hidden bg-background">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-background px-3 sm:gap-4 sm:pl-6 sm:pr-4">
        <div className="grid min-w-0 flex-1 grid-cols-[2rem_minmax(0,1fr)] items-center gap-y-1">
          <Skeleton className="row-span-2 row-start-1 size-8 shrink-0 rounded-lg" />
          <div className="col-start-2 row-start-1 flex min-w-0 items-center gap-2.5 pl-4 sm:pl-8">
            <Skeleton className="h-3.5 w-18 shrink-0 rounded" />
            <Skeleton className="hidden h-5 w-24 rounded-full sm:block" />
          </div>
          <Skeleton className="col-span-2 row-start-2 ml-2 h-5 w-full max-w-160 rounded" />
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:gap-4">
          <Skeleton className="h-7 w-25 shrink-0 rounded-full" />
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <Skeleton className="hidden h-8 w-px shrink-0 lg:block" />
          <div className="hidden items-center gap-4 lg:flex">
            <div className="flex w-20 flex-col gap-0.5">
              <Skeleton className="h-4 w-16 rounded" />
              <Skeleton className="h-4 w-12 rounded" />
            </div>
            <Skeleton className="h-7 w-px shrink-0" />
            <div className="flex flex-col gap-0.5">
              <Skeleton className="h-4 w-10 rounded" />
              <Skeleton className="h-4 w-32 rounded" />
            </div>
          </div>
          <Skeleton className="hidden h-8 w-px shrink-0 lg:block" />
          <Skeleton className="h-8 w-8 shrink-0 rounded-lg bg-success/10 sm:w-28" />
        </div>
      </header>

      <div className="shrink-0 border-b border-border bg-background/60 px-3 py-2">
        <WorkflowGraphSkeleton />
      </div>

      <div className="flex min-h-0 flex-1">
        <section className="grid flex-[1.6] content-start gap-3 border-r border-border p-5">
          <Skeleton className="h-5 w-40 rounded" />
          <Skeleton className="h-3 w-full rounded" />
          <Skeleton className="h-3 w-3/4 rounded" />
          <Skeleton className="mt-2 h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-3 w-2/3 rounded" />
        </section>
        <aside className="flex min-h-0 min-w-[340px] flex-1 flex-col bg-card p-3.5">
          <div className="grid content-start gap-2.5">
            <Skeleton className="h-4 w-36 rounded" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        </aside>
      </div>
    </main>
  );
}
