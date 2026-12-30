import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  onClose: () => void;
  /** Something in it was typed or picked and isn't saved, so Escape asks before throwing it away. */
  changed?: boolean;
  children: ReactNode;
}

/**
 * A window over the dimmed board. The page behind does not scroll while it is open, and
 * clicking the scrim does nothing, so a stray click never loses what was typed: Escape,
 * and the window's own Close and Cancel, are the ways out. Escape is easily pressed by
 * mistake, so with something changed it asks first.
 */
export function Modal({ onClose, changed = false, children }: Props) {
  const [asking, setAsking] = useState(false);
  const before = useRef<HTMLElement | null>(null);

  const keep = useCallback(() => setAsking(false), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Held down, it would answer its own question.
      if (e.key !== 'Escape' || e.repeat) return;
      if (asking) keep();
      else if (changed) {
        before.current = document.activeElement as HTMLElement | null;
        setAsking(true);
      } else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, changed, asking, keep]);

  // Back to where they were typing, once the window can take focus again.
  useEffect(() => {
    if (asking) return;
    before.current?.focus();
    before.current = null;
  }, [asking]);

  useEffect(() => {
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = was;
    };
  }, []);

  return (
    <div className="scrim">
      <div className="scrim-window" inert={asking}>
        {children}
      </div>
      {asking && <Discard onKeep={keep} onDiscard={onClose} />}
    </div>
  );
}

export function Discard({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => keepRef.current?.focus(), []);
  return (
    <div className="scrim ask">
      <div className="ask-window" role="alertdialog" aria-modal="true" aria-labelledby="ask-heading">
        <h2 id="ask-heading">Discard your changes?</h2>
        <div className="ask-buttons">
          <button type="button" className="foot-btn foot-remove" onClick={onDiscard}>
            Discard
          </button>
          <button type="button" ref={keepRef} className="foot-btn foot-save" onClick={onKeep}>
            Keep editing
          </button>
        </div>
      </div>
    </div>
  );
}
