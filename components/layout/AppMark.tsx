'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { APP_SHELL } from './constants/shell';
import { usePrefersReducedMotion } from './hooks/usePrefersReducedMotion';

const BASE_SIZE = 96;
const BLOB_PATH =
  'M40 14 C56 10 64 28 76 44 C90 62 86 84 64 86 L36 86 C14 86 10 66 22 46 C30 32 28 18 40 14Z';
const EYE_SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const HOP_DURATION = 220;

const randomBetween = (min: number, max: number) => Math.random() * (max - min) + min;

export interface AppMarkProps {
  className?: string;
  followCursor?: boolean;
  size?: number;
}

/**
 * Animated droplet brand mark: a hopping drop with eyes that glance around,
 * follow the cursor (opt-in) and blink. Plain React + CSS transitions, no
 * animation library, and it settles when the user prefers reduced motion.
 */
export const AppMark = ({ className, followCursor = false, size = BASE_SIZE }: AppMarkProps) => {
  const reduceMotion = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blink, setBlink] = useState(false);
  const [hop, setHop] = useState(false);

  useEffect(() => {
    if (reduceMotion || followCursor) return;

    let timer: ReturnType<typeof setTimeout>;
    const glance = () => {
      const center = Math.random() < 0.25;
      setLook(center ? { x: 0, y: 0 } : { x: randomBetween(-1, 1), y: randomBetween(-0.7, 0.7) });
      timer = setTimeout(glance, randomBetween(1200, 2800));
    };

    timer = setTimeout(glance, 800);
    return () => clearTimeout(timer);
  }, [reduceMotion, followCursor]);

  useEffect(() => {
    if (reduceMotion || !followCursor) return;

    const onMove = (event: PointerEvent) => {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;

      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      const strength = Math.min(distance / 160, 1);
      setLook({ x: (dx / distance) * strength, y: (dy / distance) * strength });
    };

    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [reduceMotion, followCursor]);

  useEffect(() => {
    if (reduceMotion) return;

    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setBlink(true);
        timer = setTimeout(() => {
          setBlink(false);
          schedule();
        }, 140);
      }, randomBetween(2000, 5000));
    };

    schedule();
    return () => clearTimeout(timer);
  }, [reduceMotion]);

  useEffect(() => {
    if (reduceMotion) return;

    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setHop(true);
        timer = setTimeout(() => {
          setHop(false);
          schedule();
        }, HOP_DURATION);
      }, randomBetween(2500, 4000));
    };

    schedule();
    return () => clearTimeout(timer);
  }, [reduceMotion]);

  const scale = size / BASE_SIZE;
  const isHopping = !reduceMotion && hop;
  const isBlinking = !reduceMotion && blink;
  const eyeOffset = reduceMotion ? { x: 0, y: 0 } : look;

  return (
    <div
      ref={ref}
      role="img"
      aria-label={APP_SHELL.PRODUCT_NAME}
      className={cn('relative shrink-0 text-foreground', className)}
      style={{
        width: size,
        height: size,
        transform: isHopping ? `translateY(${-10 * scale}px)` : 'translateY(0)',
        transition: `transform ${HOP_DURATION}ms ease-out`,
      }}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true" className="size-full fill-current stroke-current">
        <path d={BLOB_PATH} strokeWidth={6} strokeLinejoin="round" />
      </svg>

      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{ paddingTop: size * (20 / BASE_SIZE) }}
      >
        <div
          style={{
            transform: `translate(${eyeOffset.x * 6 * scale}px, ${eyeOffset.y * 5 * scale}px)`,
            transition: `transform 500ms ${EYE_SPRING}`,
          }}
        >
          <div
            className="flex items-center"
            style={{
              gap: size * 0.104,
              transform: isBlinking ? 'scaleY(0.1)' : 'scaleY(1)',
              transition: 'transform 100ms ease',
            }}
          >
            <span className="rounded-full bg-background" style={{ width: size * 0.104, height: size * 0.104 }} />
            <span className="rounded-full bg-background" style={{ width: size * 0.104, height: size * 0.104 }} />
          </div>
        </div>
      </div>
    </div>
  );
};
