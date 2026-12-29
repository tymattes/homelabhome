import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

export interface Room {
  width: number;
  height: number;
}

/**
 * A board's width, and the room for cards in it: less its padding, which is tighter on
 * smaller screens, and down to the bottom of the window from wherever the board starts.
 */
export function useBoardRoom() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1384);
  const [height, setHeight] = useState(Infinity);
  const [boardWidth, setBoardWidth] = useState(1440);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const top = el.getBoundingClientRect().top + window.scrollY;
      setBoardWidth(el.clientWidth);
      setWidth(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
      setHeight(Math.floor(window.innerHeight - top - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)));
    };
    measure();
    // What stands above the board moves its top.
    const ro = new ResizeObserver(measure);
    for (const sibling of el.parentElement?.children ?? [el]) ro.observe(sibling);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return { ref, width, height, boardWidth };
}

/** Hands the planned tile size to styles.css. */
export const tileStyle = (tile: number) => ({ '--tile': `${tile}px` }) as CSSProperties;
