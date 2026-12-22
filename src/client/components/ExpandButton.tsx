import type { ReactNode } from 'react';
import { ExpandIcon } from './icons';

/** The one look for "this opens the panel", in a tile's header or its body. */
export function ExpandButton({ open, onClick, children }: { open?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="lt-more" aria-haspopup="dialog" aria-expanded={open} onClick={onClick}>
      {children}
      <ExpandIcon />
    </button>
  );
}
