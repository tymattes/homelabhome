import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { GearIcon, PenIcon, TrayArrowIcon } from './icons';

/**
 * The gear beside Edit: settings. Board renames the board; Backup is the board's file
 * whole: download it, or put one back. Later settings join as sections of their own.
 */
export function SettingsMenu({ onRename, onRestore }: { onRename: () => void; onRestore: () => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      all[(at + step + all.length) % all.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="menu-wrap" ref={wrapRef} onKeyDown={onKey}>
      <button
        type="button"
        ref={buttonRef}
        className="btn-more"
        aria-label="Settings"
        title="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="settings-menu"
        onClick={() => setOpen(!open)}
      >
        <GearIcon />
      </button>
      {open && (
        <div className="menu" id="settings-menu" role="menu" aria-label="Settings" ref={menuRef}>
          <span className="menu-heading" id="settings-board">
            Board
          </span>
          <div role="group" aria-labelledby="settings-board">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close(false);
                onRename();
              }}
            >
              <PenIcon size={16} color="#C6CBE3" />
              <span>
                <span className="title">Rename board…</span>
                <span className="help">The name in the top bar and the tab</span>
              </span>
            </button>
          </div>
          <div className="menu-sep" role="separator" />
          <span className="menu-heading" id="settings-backup">
            Backup
          </span>
          <div role="group" aria-labelledby="settings-backup">
            <a role="menuitem" href="/api/backup" download onClick={() => close(false)}>
              <TrayArrowIcon color="#BD93F9" />
              <span>
                <span className="title">Download backup</span>
                <span className="help">The board, its keys and uploaded logos, as one file</span>
              </span>
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close(false);
                onRestore();
              }}
            >
              <TrayArrowIcon up />
              <span>
                <span className="title">Restore from backup…</span>
                <span className="help">Replaces the board with a file's</span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
