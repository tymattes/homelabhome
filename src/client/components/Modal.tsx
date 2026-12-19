import { useEffect, type ReactNode } from 'react';

/**
 * A window over the dimmed board. The page behind does not scroll while it is open, and
 * clicking the scrim does nothing, so a stray click never loses what was typed: Escape,
 * and the window's own Close and Cancel, are the ways out.
 */
export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = before;
    };
  }, []);

  return <div className="scrim">{children}</div>;
}
