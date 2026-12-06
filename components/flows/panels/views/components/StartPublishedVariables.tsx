'use client';

import { Braces } from 'lucide-react';
import { JsonViewer } from '@/modules/jsonViewer/components/JsonViewer';

/** The start node's published output, using the same viewer as JSON artifacts. */
export function StartPublishedVariables({ output, nodeKey }: { output: Record<string, unknown>; nodeKey: string }) {
  const count = Object.keys(output).length;

  return (
    <section className="grid gap-2">
      <h3 className="text-[13px] font-semibold m-0 flex items-center gap-1.5">
        <Braces size={13} /> Published variables
        {count > 0 && (
          <span className="text-[11px] font-normal text-muted-foreground">
            {count} {count === 1 ? 'value' : 'values'}
          </span>
        )}
      </h3>
      {count === 0 ? (
        <p className="text-muted-foreground text-[12.5px] m-0">No values were published.</p>
      ) : (
        <JsonViewer
          data={output}
          height="min(18rem, 40vh)"
          defaultExpandDepth={1}
          aria-label="Published start variables"
          className="overflow-hidden rounded-lg border border-border"
          showToolbar={false}
          showSearch={false}
        />
      )}
      <p className="text-[11px] text-muted-foreground m-0">
        Reference these values in downstream mappings with{' '}
        <code className="rounded bg-info/10 px-1 py-0.5 font-mono text-info break-all ring-1 ring-inset ring-info/20">
          {`{{nodes.${nodeKey}.output.<field>}}`}
        </code>
        .
      </p>
    </section>
  );
}
