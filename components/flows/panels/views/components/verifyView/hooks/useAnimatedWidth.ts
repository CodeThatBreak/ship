import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** Width-transition duration for label changes (see `useAnimatedWidth`). */
const WIDTH_ANIMATION_MS = 300;

// `useLayoutEffect` warns during SSR; this component tree server-renders too.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Smoothly animates an element's width when `animationKey` changes (e.g. a
 * button whose label swaps Deploy → Deploying… → phase text): CSS cannot
 * transition between intrinsic (`auto`) widths, so FLIP it — pin the old
 * pixel width, then transition to the newly measured width. The element must
 * stay mounted across key changes; unmounting resets the animation.
 */
export function useAnimatedWidth<T extends HTMLElement>(ref: RefObject<T | null>, animationKey: string): void {
  const previousKeyRef = useRef(animationKey);
  const previousWidthRef = useRef<number | null>(null);

  useIsomorphicLayoutEffect(() => {
    const element = ref.current;
    if (element == null) {
      previousWidthRef.current = null;
      previousKeyRef.current = animationKey;
      return;
    }
    if (previousKeyRef.current === animationKey) {
      previousWidthRef.current = element.offsetWidth;
      return;
    }
    previousKeyRef.current = animationKey;
    const previousWidth = previousWidthRef.current;
    const nextWidth = element.offsetWidth;
    previousWidthRef.current = nextWidth;
    if (previousWidth == null || previousWidth === 0 || nextWidth === 0 || previousWidth === nextWidth) {
      return;
    }

    element.style.transition = 'none';
    element.style.width = `${previousWidth}px`;
    element.style.overflow = 'hidden';
    void element.offsetWidth; // commit the pinned width before transitioning
    element.style.transition = `width ${WIDTH_ANIMATION_MS}ms ease`;
    element.style.width = `${nextWidth}px`;

    const cleanupStyles = () => {
      element.style.width = '';
      element.style.transition = '';
      element.style.overflow = '';
    };
    const onTransitionEnd = () => {
      clearTimeout(timer);
      cleanupStyles();
    };
    const timer = setTimeout(onTransitionEnd, WIDTH_ANIMATION_MS + 20);
    element.addEventListener('transitionend', onTransitionEnd);
    return () => {
      clearTimeout(timer);
      element.removeEventListener('transitionend', onTransitionEnd);
    };
  }, [animationKey, ref]);
}
