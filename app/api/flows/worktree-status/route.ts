import { NextResponse } from "next/server";
import { WorktreeStatusService } from "@/lib/engine/runtime/worktreeStatusService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Live dirty/ahead/behind metrics. Branch identity is read from the flow row,
 *  so this slower probe can never hide a branch name in the flows table. */
export const GET = async () => {
  const statuses = await new WorktreeStatusService().statusesForActiveFlows();
  return NextResponse.json({ statuses });
};
