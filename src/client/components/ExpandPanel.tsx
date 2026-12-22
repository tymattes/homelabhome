import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNarrow } from '../useNarrow';

const WIDTH = 400;
const MARGIN = 12;

/**
 * What an enriched tile left out, in a panel over the board. It grows from the tile's
 * top-left corner (a sheet from the bottom on a phone, over a dimmed board), so nothing on
 * the board moves. Escape, a click outside and its close button put it away, and focus goes back
 * to the button that opened it.
 */
export function ExpandPanel(p: { anchor: HTMLElement; label: string; onClose: () => void; children: ReactNode }) {
  const narrow = useNarrow();
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const { anchor, onClose } = p;

  useLayoutEffect(() => {
    if (narrow) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const left = Math.max(MARGIN, Math.min(r.left - 2, window.innerWidth - WIDTH - MARGIN));
      const height = panel.current?.offsetHeight ?? 0;
      // Below the tile's top if it fits; otherwise moved up to fit, never above the window.
      const top = Math.max(MARGIN, Math.min(r.top - 2, window.innerHeight - height - MARGIN));
      setPos({ left, top, maxHeight: window.innerHeight - top - MARGIN });
    };
    place();
    // Live data keeps arriving while it is open: refit when the panel's height changes.
    const ro = new ResizeObserver(place);
    if (panel.current) ro.observe(panel.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, narrow]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [onClose]);

  const style = narrow ? undefined : { left: pos?.left ?? -9999, top: pos?.top ?? 0, maxHeight: pos?.maxHeight, width: WIDTH };
  return (
    <>
      <div className="expand-scrim" onClick={onClose} />
      <div ref={panel} className={`expand-panel${narrow ? ' sheet' : ''}`} style={style} role="dialog" aria-modal="true" aria-label={p.label} tabIndex={-1}>
        {p.children}
      </div>
    </>
  );
}
