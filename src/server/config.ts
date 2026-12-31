// The settings read from the environment. An empty one is the same as one not set, since
// Compose and Portainer pass a variable left blank as "".

const DEFAULT_PORT = 7171;
const DEFAULT_CHECK_SECONDS = 60;
/** A check may wait 10 s for its reply, so asking more often than that gains nothing. */
export const MIN_CHECK_SECONDS = 10;
const MAX_CHECK_SECONDS = 24 * 3600;

/** Why a start failed, in words. A folder it can't write to is the usual one: Docker makes a missing bind mount as root. */
export function startProblem(e: unknown, dataDir: string, uid = process.getuid?.()): string {
  const { code, path, message } = e as NodeJS.ErrnoException;
  if (!['EACCES', 'EPERM', 'EROFS'].includes(code ?? '') || !path?.startsWith(dataDir)) return message;
  if (code === 'EROFS') return `${dataDir} is read-only, and the board is kept there. Mount it without :ro.`;
  if (uid === undefined) return `it isn't allowed to use ${path}. It needs to read and write everything in ${dataDir}.`;
  return `it isn't allowed to use ${path}. It runs as user ${uid}, which has to own the folder mounted at ${dataDir}. On the host, run: sudo chown -R ${uid} <that folder>`;
}

export function portFrom(raw: string | undefined): number {
  if (!raw) return DEFAULT_PORT;
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(port >= 1 && port <= 65535)) throw new Error(`PORT is "${raw}", but it has to be a whole number from 1 to 65535.`);
  return port;
}

/** The names besides an IP and local ones that HomeLabHome may be opened by (guard.ts), as commas or spaces separate them. */
export function allowedHostsFrom(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((entry) => {
      // As pasted from the address bar: no scheme, port or path.
      const name = entry.toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
      if (!/^(\*|(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*)$/.test(name)) throw new Error(`ALLOWED_HOSTS has "${entry}", but each has to be a name such as home.example.com or *.example.com.`);
      return name;
    });
}

/** Seconds between checks. Under the minimum it is raised to it; anything that isn't a time is refused. */
export function checkSecondsFrom(raw: string | undefined, warn: (message: string) => void = console.warn): number {
  const text = raw?.trim();
  if (!text) return DEFAULT_CHECK_SECONDS;
  const seconds = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (!(seconds > 0 && seconds <= MAX_CHECK_SECONDS)) {
    throw new Error(`CHECK_INTERVAL_SECONDS is "${text}", but it has to be a number of seconds from ${MIN_CHECK_SECONDS} to ${MAX_CHECK_SECONDS}, without a unit.`);
  }
  if (seconds >= MIN_CHECK_SECONDS) return seconds;
  warn(`CHECK_INTERVAL_SECONDS is ${text}: using ${MIN_CHECK_SECONDS}, the least it can be.`);
  return MIN_CHECK_SECONDS;
}
