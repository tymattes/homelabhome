// Shapes shared by the server and the page.

// services.yaml has clearer names for three of the values here: `secondary:` for `direct`,
// `kind: stopped` for shut-down, and `addresses: main` or `secondary` for name and direct.
// store.ts reads both and writes those.

/**
 * What a service is. Only a tracked one is checked; the other two say why not.
 * - tracked: requested once a minute, and shown up or "no reply".
 * - shut-down: on the network but deliberately off; the tile says "stopped". Never requested.
 * - external: lives off the network (a cloud service, a website). Never requested.
 */
export type ServiceKind = 'tracked' | 'shut-down' | 'external';
export const SERVICE_KINDS: readonly ServiceKind[] = ['tracked', 'shut-down', 'external'];

/**
 * What a tile shows: an address check's result for a tracked service, or the service's kind.
 * `unchecked` is one with nothing to check: an agent (AlsoOn) with no port, or a service with no page and no address.
 */
export type Status = 'up' | 'down' | 'checking' | 'shut-down' | 'external' | 'unchecked';

/**
 * The result of one address check. A gateway reply (502, 503, 504) is a reply, so it counts
 * as up; beside a secondary address, it says the proxy can't reach the app, and that one decides.
 */
export type CheckResult = 'up' | 'gateway' | 'down';

/** Which addresses the tiles write out: none, the main one (name), the secondary (direct), or both. */
export type AddressDisplay = 'none' | 'name' | 'direct' | 'both';
export const ADDRESS_DISPLAYS: readonly AddressDisplay[] = ['none', 'name', 'direct', 'both'];

/** A service's integration settings, as kept in services.yaml. */
export interface ServiceIntegration {
  type: string;
  fields: Record<string, string>;
}

/**
 * Another host a service has a part on, such as an agent that reports to it: `also:` in
 * services.yaml. The Hosts view draws it there as a small tile that opens the service.
 */
export interface AlsoOn {
  /** The host's name. One that names no host is kept, and not drawn. */
  host: string;
  /** What runs there, in a word or two. Unset, the tile says "agent". */
  as?: string;
  /** The port it listens on there. It is up while that accepts a connection; unset, it isn't checked. */
  port?: number;
  /** Its tile's place on that host, as a service's `hostOrder`. */
  hostOrder?: number;
}

/** One service, as kept in services.yaml (plus an id the server assigns). */
export interface Service {
  /** Assigned on load from the name; not written to the file. */
  id: string;
  name: string;
  /** With no page to open it may also be a port, `tcp://host:port`, or empty: then nothing is checked. */
  url: string;
  /**
   * The secondary address: another way to reach the same app, such as its IP and port. Checked
   * too, and opened while `url` doesn't answer (reach.ts).
   */
  direct?: string;
  /** A dashboard-icons name. Empty means "find one from the address". */
  icon?: string;
  /** An uploaded image, relative to the logo folder (`uploads/<file>`). Overrides `icon`. */
  logo?: string;
  /** Whether HomeLabHome requests the address once a minute (tracked), and if not, why. */
  kind: ServiceKind;
  /** False for one with no page to open, such as a reverse proxy. Its tile is not a link, and is in the Hosts view only. */
  page?: false;
  /** The host it runs on, by name. Unset, or naming no host, it is placed by its address (hosts.ts). */
  host?: string;
  /** Its place among the tiles of its host's card, from 1, once they have been arranged in the Hosts view. */
  hostOrder?: number;
  /** The other hosts it has a part on. */
  also?: AlsoOn[];
  integration?: ServiceIntegration;
}

/** A machine services run on, or a box inside one (an app platform, a VM), as kept in services.yaml. */
export interface Host {
  name: string;
  /** Its IP or hostname. Services at this address are placed here by themselves. */
  address?: string;
  /** Shown beside the address: "Raspberry Pi 4B". */
  detail?: string;
  /** The name of the host this one is inside. */
  in?: string;
}

export interface Section {
  name: string;
  /** How many tiles across the card is. Unset means 2–4, from how many it holds. */
  columns?: number;
  /**
   * Which board column (lane) the card sits in, from 1, once cards have been arranged
   * by dragging. Unset on every section means the lanes are worked out instead.
   */
  lane?: number;
  services: Service[];
}

export interface Board {
  name: string;
  /** Which addresses the tiles write out. Unset means none. */
  addresses?: AddressDisplay;
  /** The machines, in the order the Hosts view shows them. Unset when there are none. */
  hosts?: Host[];
  /**
   * The Hosts view's columns, left to right, each its cards' names from the top, once cards
   * have been arranged there. Unset means they are worked out.
   */
  hostColumns?: string[][];
  sections: Section[];
}

export type LogoSource = 'upload' | 'dashboard-icons' | 'app' | 'monogram';

export interface ResolvedLogo {
  /** Where the page loads the image from; null for a monogram. */
  src: string | null;
  source: LogoSource;
  /** The dashboard-icons variant used, when that is where it came from. */
  icon?: string;
}

/** A service as the page sees it: secrets replaced, logo resolved. */
export interface ServiceView extends Omit<Service, 'integration'> {
  resolvedLogo: ResolvedLogo;
  /** The integration whose app is known to answer at its address (detect.ts), connected or not. */
  app?: string;
  /** Set only by the Hosts view, on the tile it draws for an `also` entry: that entry, and the id of the service it is of (hosts.ts). */
  agent?: AlsoOn & { of: string };
  integration?: {
    type: string;
    /** Non-secret values. Secret fields are listed in `saved` instead. */
    fields: Record<string, string>;
    saved: string[];
  };
}

export interface SectionView extends Omit<Section, 'services'> {
  services: ServiceView[];
}

export interface BoardView {
  name: string;
  addresses?: AddressDisplay;
  hosts?: Host[];
  hostColumns?: string[][];
  sections: SectionView[];
}

/** Everything the page draws, pushed over /api/events. */
export interface AppState {
  board: BoardView;
  /** Address check results, keyed by address (an agent's is `tcp://host:port`, hosts.ts). An address not in here has not been checked yet. */
  status: Record<string, CheckResult>;
  /** Live data fetched by integration modules, keyed by service id. */
  live: Record<string, LiveData>;
  /** Set while the board still has some of the demo board's made-up services. */
  demo?: true;
}

export type LiveData = { ok: true; data: unknown; at: string } | { ok: false; error: string; at: string };

/** What the add/edit form sends. */
export interface ServiceInput {
  name: string;
  url: string;
  direct?: string;
  icon?: string;
  logo?: string;
  /** Left out, it is tracked. */
  kind?: ServiceKind;
  /** Whether it has a page to open. Left out, that stays as it is; a new service has one. */
  page?: boolean;
  section: string;
  /** The host it runs on. Left out, it is placed by its address. */
  host?: string;
  /** The other hosts it has a part on. Left out, they stay as they are. */
  also?: AlsoOn[];
  /** Leave out for a plain tile. A secret left empty keeps the saved value. */
  integration?: ServiceIntegration;
}

/** What the Hosts window's form sends. */
export interface HostInput {
  name: string;
  address?: string;
  detail?: string;
  in?: string;
  /** Ids of services to put here, and of services to send back to being placed by address. */
  tick?: string[];
  untick?: string[];
}

export interface LayoutInput {
  sections: { name: string; ids: string[]; lane?: number; /** Left out, the section keeps its own. */ columns?: number }[];
  /** What was moved in the Hosts view. */
  hosts?: {
    /** Every host's name, in order. */
    order?: string[];
    columns?: string[][];
    /** The services whose host or place on it changed. `host: null` is placed by address. */
    tiles?: { id: string; host: string | null; order: number | null; /** All of them, when one was moved. */ also?: AlsoOn[] }[];
  };
}

/** What a board holds, as the restore window compares it. */
export interface BoardCounts {
  sections: number;
  services: number;
  /** Services with an uploaded logo. */
  uploads: number;
  /** Services connected to an integration. */
  connected: number;
  hosts: number;
}

/** What a backup holds against the board now, and what a restore of it leaves out. */
export interface RestoreSummary {
  now: BoardCounts;
  file: BoardCounts & { name: string; exportedAt: string | null };
  /** What the file holds that the restore leaves out, in words. These do not stop it. */
  problems: string[];
}

/** What POST /api/restore?dryRun=1 answers: the file read, nothing changed yet. */
export interface RestoreCheck extends RestoreSummary {
  /** The folder on the server where the board as it is now would be kept. */
  backupDir: string;
}
