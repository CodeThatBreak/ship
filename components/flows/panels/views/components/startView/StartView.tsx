"use client";

import { PanelShell } from "@/components/flows/panels/components/shell/PanelShell";
import { StartValuesDialog } from "../StartValuesDialog";
import { StartViewContent } from "./components/StartViewContent";
import { useStartView } from "./hooks/useStartView";

/** Thin composition for the Start node's shell, state content, and values dialog. */
export default function StartView() {
  const { node, flow, contentVariant, content, dialogProps } = useStartView();

  return (
    <>
      <PanelShell
        node={node}
        flow={flow}
        hideFailed
        runningLabel="Starting the flow…"
        contentVariant={contentVariant}
      >
        <StartViewContent {...content} />
      </PanelShell>
      <StartValuesDialog {...dialogProps} />
    </>
  );
}
