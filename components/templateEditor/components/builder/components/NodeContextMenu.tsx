'use client';
/**
 * The right-click menu on a node — currently the duplicate action (Phase 6, G3).
 */
export interface NodeContextMenuState {
  x: number;
  y: number;
  nodeKey: string;
}

export interface NodeContextMenuProps {
  menu: NodeContextMenuState;
  onDuplicate: (key: string) => void;
  onClose: () => void;
}

export function NodeContextMenu({ menu, onDuplicate, onClose }: NodeContextMenuProps) {
  return (
    <div
      className="fixed z-50 min-w-[9rem] rounded-lg border border-border bg-card py-1 shadow-lg"
      style={{ left: menu.x, top: menu.y }}
      onPointerDown={e => e.stopPropagation()}
    >
      <button
        type="button"
        className="w-full px-3 py-1.5 text-left text-[12px] hover:bg-muted"
        onClick={() => {
          onDuplicate(menu.nodeKey);
          onClose();
        }}
      >
        Duplicate node
      </button>
    </div>
  );
}
