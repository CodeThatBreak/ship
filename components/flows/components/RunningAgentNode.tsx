import Link from "next/link";
import { Cloud, FolderGit2 } from "lucide-react";
import { RUN_MODE } from "@/constants/execution";
import type { AgentStatus } from "../hooks/useAgentStatus";

export const RunningAgentNode = ({ agent }: { agent: AgentStatus }) => {
  const label = agent.label ? agent.label : agent.node;

  return (
    <Link
      href={`/flows/${agent.flowId}`}
      className="hidden max-w-[220px] items-center gap-1 rounded-lg bg-muted px-1.5 py-0.5 transition-colors hover:text-foreground sm:inline-flex"
      title={`${label} is running`}
    >
      <span className="truncate">{label}</span>
      {agent.mode === RUN_MODE.LOCAL ? (
        <FolderGit2 size={9} className="shrink-0 opacity-60" />
      ) : (
        <Cloud size={9} className="shrink-0 opacity-60" />
      )}
    </Link>
  );
};
