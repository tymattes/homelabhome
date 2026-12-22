import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AddressDisplay } from '../../shared/types';
import type { Theme } from '../theme';
import { GearIcon, HostIcon, LinkIcon, PenIcon, PlusIcon, ThemeIcon, TrayArrowIcon } from './icons';

const ADDRESS_CHOICES: { value: AddressDisplay; label: string; name: string }[] = [
  { value: 'none', label: 'None', name: 'No addresses' },
  { value: 'name', label: 'Main', name: 'The main address' },
  { value: 'direct', label: 'Second', name: 'The secondary address' },
  { value: 'both', label: 'Both', name: 'Both addresses' },
];

const THEMES: { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

interface Props {
  addresses: AddressDisplay;
  onAddresses: (a: AddressDisplay) => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** Only where there is no edit mode to hold them: on a phone, or with nothing on the board. */
  board?: { onAdd: () => void; onRename: () => void; onHosts: () => void };
  onRestore: () => void;
}

/**
 * The gear, in sections: Appearance is this browser's light or dark, and which addresses the
 * tiles write out; Backup is the board's file whole: download it, or put one back. What changes
 * the board is in edit mode, except where there is none (`board`). Later settings join as
 * sections of their own.
 */
export function SettingsMenu({ addresses, onAddresses, theme, onTheme, board, onRestore }: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])].filter((el) => el.offsetParent); // a phone hides the addresses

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
    } else if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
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
        id="settings-button"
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
          {board && (
            <>
              <button
                type="button"
                role="menuitem"
                className="menu-main"
                onClick={() => {
                  close(false);
                  board.onAdd();
                }}
              >
                <PlusIcon size={16} />
                <span>
                  <span className="title">Add service</span>
                  <span className="help">A name and an address are enough</span>
                </span>
              </button>
              <div className="menu-sep" role="separator" />
              <span className="menu-heading" id="settings-board">
                Board
              </span>
              <div role="group" aria-labelledby="settings-board">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(false);
                    board.onRename();
                  }}
                >
                  <PenIcon size={16} />
                  <span>
                    <span className="title">Rename board…</span>
                    <span className="help">The name in the top bar and the tab</span>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(false);
                    board.onHosts();
                  }}
                >
                  <HostIcon size={16} />
                  <span>
                    <span className="title">Hosts…</span>
                    <span className="help">The machines your services run on</span>
                  </span>
                </button>
              </div>
              <div className="menu-sep" role="separator" />
            </>
          )}
          <span className="menu-heading">Appearance</span>
          <div className="menu-choice" role="group" aria-labelledby="settings-theme" aria-describedby="settings-theme-help">
            <span className="title" id="settings-theme">
              <ThemeIcon />
              Theme
            </span>
            <div className="segments">
              {THEMES.map((c) => (
                <button key={c.value} type="button" role="menuitemradio" aria-checked={theme === c.value} onClick={() => onTheme(c.value)}>
                  {c.label}
                </button>
              ))}
            </div>
            <span className="help" id="settings-theme-help">
              Saved in this browser
            </span>
          </div>
          {/* Stays open on a choice, so the tiles can be seen changing. A phone's tiles never show addresses. */}
          <div className="menu-choice addresses-choice" role="group" aria-labelledby="settings-addresses" aria-describedby="settings-addresses-help">
            <span className="title" id="settings-addresses">
              <LinkIcon />
              Addresses on tiles
            </span>
            <div className="segments">
              {ADDRESS_CHOICES.map((c) => (
                <button key={c.value} type="button" role="menuitemradio" aria-checked={addresses === c.value} aria-label={c.name} onClick={() => onAddresses(c.value)}>
                  {c.label}
                </button>
              ))}
            </div>
            <span className="help" id="settings-addresses-help">
              For everyone who opens this board
            </span>
          </div>
          <div className="menu-sep" role="separator" />
          <span className="menu-heading" id="settings-backup">
            Backup
          </span>
          <div role="group" aria-labelledby="settings-backup">
            <a role="menuitem" href="/api/backup" download onClick={() => close(false)}>
              <TrayArrowIcon />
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
