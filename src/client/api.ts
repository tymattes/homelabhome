import type { IntegrationDefinition, TestResult } from '../shared/integration';
import type { AddressDisplay, AppState, HostInput, LayoutInput, ResolvedLogo, RestoreCheck, RestoreSummary, ServiceInput } from '../shared/types';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HomeLabHome answered ${res.status}.`);
  return data as T;
}

/** POST a file's text as it is: a backup is JSON already. */
async function send<T>(path: string, text: string): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: text });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HomeLabHome answered ${res.status}.`);
  return data as T;
}

export const api = {
  state: () => call<AppState>('GET', '/api/state'),
  addService: (s: ServiceInput) => call<AppState>('POST', '/api/services', s),
  updateService: (id: string, s: ServiceInput) => call<AppState>('PUT', `/api/services/${encodeURIComponent(id)}`, s),
  removeService: (id: string) => call<AppState>('DELETE', `/api/services/${encodeURIComponent(id)}`),
  /** Take what is left of the demo off the board. */
  clearDemo: () => call<AppState>('DELETE', '/api/demo'),
  layout: (l: LayoutInput) => call<AppState>('PUT', '/api/layout', l),
  addHost: (h: HostInput) => call<AppState>('POST', '/api/hosts', h),
  updateHost: (name: string, h: HostInput) => call<AppState>('PUT', `/api/hosts?${new URLSearchParams({ name })}`, h),
  removeHost: (name: string) => call<AppState>('DELETE', `/api/hosts?${new URLSearchParams({ name })}`),
  orderHosts: (names: string[]) => call<AppState>('PUT', '/api/hosts/order', { names }),
  rename: (name: string) => call<AppState>('PUT', '/api/board', { name }),
  renameSection: (section: string, name: string) => call<AppState>('PUT', `/api/sections?${new URLSearchParams({ name: section })}`, { name }),
  showAddresses: (addresses: AddressDisplay) => call<AppState>('PUT', '/api/board', { addresses }),
  integrations: () => call<IntegrationDefinition[]>('GET', '/api/integrations'),
  /** The integration whose app is at an address, or null, and whether anything answered. */
  detectIntegration: (url: string) => call<{ id: string | null; replied: boolean }>('GET', `/api/integrations/detect?${new URLSearchParams({ url })}`),
  testIntegration: (id: string, body: { url: string; fields: Record<string, string>; serviceId?: string }) =>
    call<TestResult>('POST', `/api/integrations/${encodeURIComponent(id)}/test`, body),
  icons: () => call<string[]>('GET', '/api/logos/icons'),
  guessIcon: async (name: string) => (name.trim() ? (await call<{ icon: string | null }>('GET', `/api/logos/guess?name=${encodeURIComponent(name)}`)).icon : null),
  resolveLogo: (q: { name: string; icon: string; url: string }) =>
    call<ResolvedLogo>('GET', `/api/logos/resolve?${new URLSearchParams({ name: q.name, icon: q.icon, url: q.url })}`),
  /** Read a backup file and say what it holds, changing nothing. */
  checkBackup: (text: string) => send<RestoreCheck>('/api/restore?dryRun=1', text),
  /** Replace the board with a backup's. */
  restore: (text: string) => send<{ summary: RestoreSummary; state: AppState }>('/api/restore', text),
  upload: async (file: File) => {
    // Said here too, as the server hangs up on a large one, which a browser reports as a lost connection.
    if (file.size > 2 * 1024 * 1024) throw new Error('That image is over 2 MB.');
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/uploads', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'The upload failed.');
    return data as { logo: string; src: string };
  },
};
