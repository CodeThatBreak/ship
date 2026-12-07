'use client';
/**
 * React Flow measures each node and reports it as a `dimensions` change. The
 * controlled nodes we hand back must carry `measured`, otherwise every time the
 * graph is replaced (a layout autosave re-seeds the draft) React Flow re-adopts
 * unmeasured nodes and dragging logs error #015 — nodes can render at zero size
 * until the observer measures them again.
 */
import { useCallback, useState } from 'react';

export type MeasuredSize = { width: number; height: number };

export interface MeasuredNodesApi {
  measured: Record<string, MeasuredSize>;
  adopt: (id: string, size: MeasuredSize) => void;
  forget: (id: string) => void;
}

export function useMeasuredNodes(): MeasuredNodesApi {
  const [measured, setMeasured] = useState<Record<string, MeasuredSize>>({});

  const adopt = useCallback((id: string, size: MeasuredSize) => {
    setMeasured(cur => {
      const prev = cur[id];
      if (prev && prev.width === size.width && prev.height === size.height) {
        return cur;
      }
      return { ...cur, [id]: size };
    });
  }, []);

  const forget = useCallback((id: string) => {
    setMeasured(cur => {
      if (!(id in cur)) return cur;
      const next = { ...cur };
      delete next[id];
      return next;
    });
  }, []);

  return { measured, adopt, forget };
}
