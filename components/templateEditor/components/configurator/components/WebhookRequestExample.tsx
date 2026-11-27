"use client";
/** Collapsed-by-default request example for a webhook-triggered node. */
import { ChevronRight } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../ui/collapsible';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '../../../../ui/code-block';

export function WebhookRequestExample({
  fields,
}: {
  fields: { key: string; type: string }[];
}) {
  const sampleValue = (type: string): unknown =>
    type === "number"
      ? 0
      : type === "boolean"
        ? true
        : type === "object"
          ? {}
          : type === "array"
            ? []
            : "…";
  const body = fields.length
    ? JSON.stringify(
        Object.fromEntries(fields.map((field) => [field.key, sampleValue(field.type)])),
        null,
        2,
      )
    : "{}";
  const curl = `curl -X POST /api/hooks/{hook_id} \\
  -H "webhook-id: demo-delivery-1" \\
  -H "webhook-timestamp: $(date +%s)" \\
  -H "x-devflow-secret: {secret}" \\
  -H "content-type: application/json" \\
  -d '${body}'`;

  return (
    <Collapsible className="grid gap-2">
      <CollapsibleTrigger
        render={
          <button className="group flex w-fit items-center gap-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground transition-colors" />
        }
      >
        <ChevronRight className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
        Request example
      </CollapsibleTrigger>
      <CollapsibleContent>
        <CodeBlock size="sm">
          <CodeBlockHeader>
            <CodeBlockTitle>Resumes this node</CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton value={curl} />
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockContent>{curl}</CodeBlockContent>
        </CodeBlock>
      </CollapsibleContent>
    </Collapsible>
  );
}
