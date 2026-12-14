'use client';
import { useEffect, useState } from 'react';

const TICK_MS = 1000;

/** A shared 1s wall-clock tick (§2.6 — the tick is a sync with the external
 *  clock, the state it feeds is derived in render). `enabled` false freezes
 *  the tick and stops the interval (no background work for hidden clocks). */
export const useNowTick = (enabled: boolean): number => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [enabled]);

  return now;
};
