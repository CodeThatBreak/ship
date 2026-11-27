"use client";
/** The data contract: incoming fields from upstream nodes and this node's published output. */
import { Skeleton } from '../../../../../ui/skeleton';
import type { EditorNode, NodeContract } from '../../../../types';
import type { UpstreamGroup } from '../../hooks/useUpstreamGroups';
import { schemaRows } from '../../../../variables';

export function ContractView({
  contract,
  node,
  groups,
}: {
  contract: NodeContract | null;
  node: EditorNode;
  /** the connected upstream nodes' published outputs — this node's input */
  groups: UpstreamGroup[];
}) {
  if (!contract) return <ContractViewSkeleton />;
  const rows = schemaRows(contract.output);
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h4 className="text-[13px] font-semibold m-0">Incoming data</h4>
        {groups.length === 0 && (
          <p className="text-[12px] leading-relaxed text-muted-foreground m-0">
            No upstream node connected. Connect one on the canvas to inherit its output.
          </p>
        )}
        {groups.length > 0 && (
          <p className="text-[11.5px] leading-relaxed text-muted-foreground m-0">
            Merged from connected nodes. If multiple parents publish the same field, the last to finish wins.
          </p>
        )}
        {groups.map((group) => (
          <div key={group.source.key} className="grid gap-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[12px] font-medium truncate">{group.label}</span>
              <code className="font-mono text-[10.5px] text-muted-foreground">{group.source.key}</code>
            </div>
            <ContractTable rows={group.fields} empty="No declared output fields." />
          </div>
        ))}
      </section>
      <section className="grid gap-2">
        <h4 className="text-[13px] font-semibold m-0">Published output</h4>
        <ContractTable rows={rows} empty="No declared output fields." />
        {(() => {
          const out = contract.output;
          if (!out || typeof out !== "object") return null;
          const schema = out as Record<string, unknown>;
          if (schema.type !== "object") return null;
          const properties = schema.properties;
          if (!properties || typeof properties !== "object") return null;
          if ((properties as Record<string, unknown>).markdown !== undefined) return null;
          return (
            <p className="text-[11.5px] leading-relaxed text-muted-foreground m-0">
              Downstream nodes can reference{" "}
              <code className="font-mono">
                {"{{nodes." + node.key + ".output.<field>}}"}
              </code>
            </p>
          );
        })()}
      </section>
    </div>
  );
}

function ContractTable({
  rows,
  empty,
}: {
  rows: { name: string; type: string; required: boolean }[];
  empty: string;
}) {
  if (!rows.length)
    return <p className="text-[12px] text-muted-foreground m-0">{empty}</p>;
  return (
    <div className="border border-border rounded-lg overflow-hidden text-[12.5px]">
      {rows.map((row) => (
        <div
          key={row.name}
          className="flex items-center gap-2 px-3 py-2 border-b border-border last:border-0"
        >
          <code className="font-mono text-info">{row.name}</code>
          <span className="text-[11px] text-muted-foreground">{row.type}</span>
          {row.required && <span className="ml-auto text-[10.5px] text-warning">Required</span>}
        </div>
      ))}
    </div>
  );
}

/** Loading state mirrors the incoming and published output sections. */
function ContractViewSkeleton() {
  const sections = ["Incoming data", "Published output"];
  return (
    <div className="grid gap-6" aria-hidden>
      {sections.map((title) => (
        <section key={title} className="grid gap-2">
          <Skeleton className="h-3.5 w-28" />
          <div className="border border-border rounded-lg overflow-hidden">
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="flex items-center gap-2 px-3 py-2 border-b border-border last:border-0"
              >
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-10" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
