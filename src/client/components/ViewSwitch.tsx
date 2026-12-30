import { VIEW_NOTE, type View } from '../view';
import { HostIcon, SectionsIcon } from './icons';

/** Apps, what can be opened, by section; or Hosts, every service, by the host it runs on. */
export function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div className="switch" role="group" aria-label="View">
      {/* The group's own name says this to a screen reader. */}
      <span className="switch-label" aria-hidden="true">
        View
      </span>
      <button type="button" title={VIEW_NOTE.categories} aria-pressed={view === 'categories'} onClick={() => onChange('categories')}>
        <SectionsIcon />
        Apps
      </button>
      <button type="button" title={VIEW_NOTE.hosts} aria-pressed={view === 'hosts'} onClick={() => onChange('hosts')}>
        <HostIcon />
        Hosts
      </button>
    </div>
  );
}
