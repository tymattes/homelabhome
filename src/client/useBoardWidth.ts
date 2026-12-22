import { useLayoutEffect, useRef, useState } from 'react';

/** A board's width, and the room for lanes in it: less its padding, which is tighter on smaller screens. */
export function useBoardWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1384);
  const [boardWidth, setBoardWidth] = useState(1440);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setBoardWidth(el.clientWidth);
      setWidth(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width, boardWidth };
}
