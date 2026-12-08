import { useCallback, useEffect, useRef } from 'react';

/** Distance (px) before the viewport's bottom edge at which the sentinel
 *  fires — starts the next page fetch slightly before the user runs out. */
const ROOT_MARGIN_PX = '256px';

type UseInfiniteScrollOptions = {
  /** Called when the sentinel element enters the viewport. Callers should be
   *  idempotent — e.g. `useInfiniteQuery`'s `fetchNextPage` dedupes in flight
   *  page fetches, so repeat intersections are harmless. */
  onIntersect: () => void;
  /** When true the sentinel stops firing (all pages fetched / a fetch in flight). */
  disabled?: boolean;
};

/**
 * Shared sentinel hook for "scroll pagination instead of pages" — observe an
 * element and fire `onIntersect` when it scrolls into (or near) the viewport.
 * Returns a ref callback to attach to the sentinel element; the hook owns the
 * IntersectionObserver lifecycle.
 */
export function useInfiniteScroll({ onIntersect, disabled = false }: UseInfiniteScrollOptions) {
  const onIntersectRef = useRef(onIntersect);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    onIntersectRef.current = onIntersect;
    disabledRef.current = disabled;
  });

  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  /** Ref callback: attach the sentinel element to a fresh IntersectionObserver. */
  const sentinelRef = useCallback((node: HTMLElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (disabledRef.current) return;
        if (entries.some((entry) => entry.isIntersecting)) {
          onIntersectRef.current();
        }
      },
      { rootMargin: ROOT_MARGIN_PX },
    );
    observer.observe(node);
    observerRef.current = observer;
  }, []);

  return sentinelRef;
}
