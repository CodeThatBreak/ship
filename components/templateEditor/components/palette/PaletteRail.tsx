/**
 * The palette's collapsed rail: a slim strip with the restore button and a
 * vertical label.
 */
import { Button } from '../../../ui/button';
import { PanelLeftOpen } from "lucide-react";

export function PaletteRail({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="flex w-11 shrink-0 flex-col items-center border-r border-border bg-card py-3">
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground hover:text-foreground"
        onClick={onOpen}
        title="Show the node palette"
      >
        <PanelLeftOpen size={16} />
      </Button>
      <div className="mt-2 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70 [writing-mode:vertical-rl]">
        Nodes
      </div>
    </div>
  );
}
