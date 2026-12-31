import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { liveAddress, savedAt } from '../shared/reach.js';
import type { AppState, Board, BoardView, HostInput, LayoutInput, RestoreCheck, Service, ServiceInput } from '../shared/types.js';
import { applyRestore, backupFilename, makeBackup, MAX_BACKUP_BYTES, planRestore } from './backup.js';
import { hasDemo, withoutDemo } from './demo.js';
import { AppDetector } from './detect.js';
import { jsonBody, jsonOnly, knownHostOnly, sameSiteOnly } from './guard.js';
import type { IntegrationModule } from './integrations/types.js';
import { definitionOf, IntegrationError } from './integrations/types.js';
import { contextFor, LiveRunner } from './live.js';
import { fetchImage, LogoResolver, MAX_IMAGE_BYTES } from './logos.js';
import { agentAddress } from '../shared/hosts.js';
import { StatusMonitor } from './status.js';
import { addressesOf, BoardError, normaliseUrl, sentNoPage, Store } from './store.js';

export interface AppDeps {
  store: Store;
  monitor: StatusMonitor;
  logos: LogoResolver;
  live: LiveRunner;
  /** Left out, apps are found only when the form asks, and not remembered. */
  detector?: AppDetector;
  modules: IntegrationModule[];
  clientDir?: string;
  /** Names it may be opened by, besides its IP and local ones. */
  allowedHosts?: string[];
}

/** The board as the page sees it: logos from the cache, secrets left out. */
export function viewOf(board: Board, logos: LogoResolver, modules: IntegrationModule[], detector?: AppDetector): BoardView {
  return {
    name: board.name,
    ...(board.addresses ? { addresses: board.addresses } : {}),
    ...(board.hosts ? { hosts: board.hosts } : {}),
    ...(board.hostColumns?.length ? { hostColumns: board.hostColumns } : {}),
    sections: board.sections
      .filter((s) => s.services.length > 0)
      .map((s) => ({
        ...s,
        services: s.services.map(({ integration, ...svc }) => {
          const app = detector?.appAt(liveAddress(svc));
          const view = { ...svc, resolvedLogo: logos.peek(svc), ...(app ? { app } : {}) };
          if (!integration) return view;
          const mod = modules.find((m) => m.id === integration.type);
          const fields: Record<string, string> = {};
          const saved: string[] = [];
          for (const [k, v] of Object.entries(integration.fields)) {
            // A field the module does not declare could be anything, so it is treated as a secret.
            const kind = mod?.fields.find((f) => f.id === k)?.kind ?? 'secret';
            if (kind === 'secret') saved.push(k);
            else fields[k] = v;
          }
          return { ...view, integration: { type: integration.type, fields, saved } };
        }),
      })),
  };
}

/** The most a request may send, but for a backup and an image: far more than any form does. */
const MAX_BODY_BYTES = 1024 * 1024;
/** What a form adds around the file in it. */
const FORM_BYTES = 16 * 1024;

export function createApp({ store, monitor, logos, live, modules, detector = new AppDetector(modules), clientDir, allowedHosts }: AppDeps) {
  const app = new Hono();

  const state = (): AppState => ({
    board: viewOf(store.board, logos, modules, detector),
    status: monitor.snapshot(),
    live: live.snapshot(),
    ...(hasDemo(store.board) ? { demo: true } : {}),
  });

  // ------------------------------------------------------------ keeping everything in step

  const subscribers = new Set<() => void>();
  let pendingBroadcast: NodeJS.Timeout | null = null;
  const broadcast = () => {
    // Coalesce bursts (a whole round of checks finishing together) into one push.
    if (pendingBroadcast) return;
    pendingBroadcast = setTimeout(() => {
      pendingBroadcast = null;
      subscribers.forEach((fn) => fn());
    }, 50);
  };

  const onBoard = (board: Board) => {
    const services = board.sections.flatMap((s) => s.services);
    // Only tracked services are requested; shut-down and external ones never are.
    const own = services.filter((s) => s.kind === 'tracked').flatMap((s) => [s.url, s.direct ?? '']).filter(Boolean);
    // An agent with a port is checked whatever the service is: a cloud app's agent runs here.
    const agents = services.flatMap((s) => s.also ?? []).flatMap((a) => agentAddress(a, board.hosts ?? []) ?? []);
    monitor.setUrls([...own, ...agents]);
    live.sync(board);
    detector.sync(board);
    // Logos are found when a service arrives, by the form or by hand, and cached.
    for (const s of services) void logos.resolve(s).catch(() => {});
    broadcast();
  };
  store.on('change', onBoard);
  monitor.on('change', broadcast);
  logos.on('change', broadcast);
  live.on('change', broadcast);
  detector.on('change', broadcast);
  onBoard(store.board);

  // ------------------------------------------------------------ the API

  app.onError((err, c) => {
    if (err instanceof BoardError) return c.json({ error: err.message }, 400);
    console.error(err);
    return c.json({ error: 'Something went wrong on the server.' }, 500);
  });

  app.use('*', knownHostOnly(allowedHosts));

  // Reads are covered too: a backup holds every key, and some use a saved one.
  app.use('/api/*', sameSiteOnly);

  // Stopped as it arrives, before it is all in memory. A restore has its own, larger limit.
  const small = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'That is more than HomeLabHome takes at once.' }, 413) });
  app.use('/api/*', (c, next) => (['/api/uploads', '/api/restore'].includes(c.req.path) ? next() : small(c, next)));

  app.get('/api/state', (c) => c.json(state()));

  app.get('/api/events', (c) =>
    streamSSE(c, async (stream) => {
      let open = true;
      const send = () => {
        if (open) void stream.writeSSE({ event: 'state', data: JSON.stringify(state()) });
      };
      subscribers.add(send);
      stream.onAbort(() => {
        open = false;
        subscribers.delete(send);
      });
      send();
      while (open) {
        // So the page can tell a quiet server from a lost one (connection.ts). Never empty: a browser drops an event with no data.
        await stream.sleep(25_000);
        if (open) await stream.writeSSE({ event: 'ping', data: 'ping' });
      }
    }),
  );

  /** Fields the form showed and somebody emptied. Not secrets: those are never shown, so an empty one means "keep it". */
  const emptied = (mod: IntegrationModule | undefined, typed: Record<string, string> = {}) =>
    (mod?.fields ?? []).filter((f) => f.kind !== 'secret' && f.id in typed && !String(typed[f.id] ?? '').trim()).map((f) => f.id);

  /**
   * A module's fields as typed, with one left empty read from the saved service. A saved
   * secret only goes to an address that service already has, or whoever could change the
   * address could have the key sent to them: anywhere else it has to be typed again.
   */
  const mergedFields = (mod: IntegrationModule, typed: Record<string, string>, address: string, was?: Service) => {
    const saved = was?.integration?.type === mod.id ? was.integration.fields : {};
    const known = !!was && savedAt(was, address);
    const out: Record<string, string> = {};
    for (const f of mod.fields) {
      const v = String(typed[f.id] ?? '').trim();
      if (!v && !known && f.kind === 'secret' && saved[f.id]) {
        throw new BoardError(`New address: enter the ${f.label} again.`);
      }
      const value = v || (known && !emptied(mod, typed).includes(f.id) ? saved[f.id] : '');
      if (value) out[f.id] = value;
    }
    return out;
  };

  /**
   * A new or changed connection is saved only once the app has accepted it and said it is
   * that app, so a tile can't be connected as the wrong one. An app that is down can't say,
   * which stops a new connection but not a change to one that already worked.
   */
  const checkConnection = async (input: ServiceInput, id?: string) => {
    const mod = modules.find((m) => m.id === input.integration?.type);
    if (!mod) return;
    const was = id ? store.find(id)?.service : undefined;
    const saved = was?.integration?.type === mod.id ? was.integration : undefined;
    const address = liveAddress(addressesOf(input, sentNoPage(input, was)));
    // Nowhere to read from, as with no page it can be: it is saved without live data.
    if (!address) return;
    let fields: Record<string, string>;
    try {
      fields = mergedFields(mod, input.integration!.fields ?? {}, address, was);
    } catch (e) {
      throw new BoardError(`Not saved. ${(e as Error).message}`);
    }
    if (input.kind === 'shut-down') return;
    const same = saved && liveAddress(was!) === address && mod.fields.every((f) => (fields[f.id] ?? '') === (saved.fields[f.id] ?? ''));
    if (same) return;
    let error: string;
    try {
      const result = await mod.test(contextFor(address, fields, mod));
      if (result.ok) return;
      error = result.error;
    } catch (e) {
      if (saved && e instanceof IntegrationError && e.temporary) return;
      error = (e as Error).message;
    }
    throw new BoardError(`Not saved. Can't connect to ${mod.name}: ${error}`);
  };

  app.post('/api/services', jsonOnly, async (c) => {
    const input = await jsonBody<ServiceInput>(c);
    await checkConnection(input);
    const svc = store.add(input);
    await logos.resolve(svc).catch(() => {});
    return c.json(state(), 201);
  });

  app.put('/api/services/:id', jsonOnly, async (c) => {
    const input = await jsonBody<ServiceInput>(c);
    await checkConnection(input, c.req.param('id'));
    const mod = modules.find((m) => m.id === input.integration?.type);
    const svc = store.update(c.req.param('id'), input, emptied(mod, input.integration?.fields));
    await logos.resolve(svc).catch(() => {});
    return c.json(state());
  });

  app.delete('/api/services/:id', (c) => {
    store.remove(c.req.param('id'));
    return c.json(state());
  });

  app.put('/api/board', jsonOnly, async (c) => {
    const input = await jsonBody<{ name?: unknown; addresses?: unknown }>(c);
    if (input.addresses !== undefined) store.showAddresses(input.addresses);
    if (input.name !== undefined || input.addresses === undefined) store.rename(input.name);
    return c.json(state());
  });

  app.put('/api/layout', jsonOnly, async (c) => {
    store.layout(await jsonBody<LayoutInput>(c));
    return c.json(state());
  });

  // Named in the query, as a host is below.
  app.put('/api/sections', jsonOnly, async (c) => {
    store.renameSection(c.req.query('name') ?? '', (await jsonBody<{ name?: unknown }>(c)).name);
    return c.json(state());
  });

  // A host is named in the query, not the path: its name is whatever was typed, slashes and dots included.
  app.post('/api/hosts', jsonOnly, async (c) => {
    store.addHost(await jsonBody<HostInput>(c));
    return c.json(state(), 201);
  });

  app.put('/api/hosts', jsonOnly, async (c) => {
    store.updateHost(c.req.query('name') ?? '', await jsonBody<HostInput>(c));
    return c.json(state());
  });

  app.delete('/api/hosts', (c) => {
    store.removeHost(c.req.query('name') ?? '');
    return c.json(state());
  });

  app.put('/api/hosts/order', jsonOnly, async (c) => {
    store.orderHosts((await jsonBody<{ names?: unknown }>(c)).names);
    return c.json(state());
  });

  /** Take what is left of the demo off the board. A copy of services.yaml is kept first, as for a restore. */
  app.delete('/api/demo', (c) => {
    if (hasDemo(store.board)) store.replace(withoutDemo(store.board));
    return c.json(state());
  });

  /** The whole board as one file: services, integration keys and uploaded logos. */
  app.get('/api/backup', (c) => {
    const backup = makeBackup(store.board, logos.dir);
    return c.body(JSON.stringify(backup, null, 2), 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${backupFilename(backup.exportedAt)}"`,
      'Cache-Control': 'no-store',
    });
  });

  /**
   * Restore from a backup. With ?dryRun=1 it only reads the file and says what it holds;
   * without, it replaces the board, keeping a copy of the old services.yaml first.
   */
  app.post(
    '/api/restore',
    jsonOnly,
    bodyLimit({
      maxSize: MAX_BACKUP_BYTES,
      onError: (c) => c.json({ error: `That file is over ${MAX_BACKUP_BYTES / 1024 / 1024} MB, which is more than a backup can be.` }, 413),
    }),
    async (c) => {
      const plan = planRestore(await c.req.text(), store.board, logos.dir);
      const dry = c.req.query('dryRun');
      if (dry !== undefined && dry !== '0' && dry !== 'false') return c.json({ ...plan.summary, backupDir: store.snapshotDir } satisfies RestoreCheck);
      applyRestore(plan, store, logos);
      return c.json({ summary: plan.summary, state: state() });
    },
  );

  /** Every dashboard-icons name, for the form's logo list. */
  app.get('/api/logos/icons', async (c) => {
    await logos.icons.load();
    c.header('Cache-Control', 'public, max-age=3600');
    return c.json(logos.icons.list());
  });

  /** A thumbnail for the logo list, fetched through the container so the page stays on the LAN. */
  app.get('/api/logos/thumb/:name', async (c) => {
    await logos.icons.load();
    const url = logos.icons.thumbUrl(c.req.param('name'));
    const img = url ? await fetchImage(url) : null;
    if (!img) return c.body(null, 404);
    const type: Record<string, string> = { webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml' };
    return c.body(new Uint8Array(img.body), 200, {
      'Content-Type': type[img.ext] ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=604800',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    });
  });

  /** The dashboard-icons name the form fills in as a name is typed. */
  app.get('/api/logos/guess', async (c) => {
    await logos.icons.load();
    return c.json({ icon: logos.icons.guess(c.req.query('name') ?? '') ?? null });
  });

  /** What the form's preview tile shows. Finding it here also caches it for the save. */
  app.get('/api/logos/resolve', async (c) => {
    const url = c.req.query('url') ?? '';
    const name = c.req.query('name') ?? '';
    const icon = c.req.query('icon') || undefined;
    let address = '';
    try {
      address = url ? normaliseUrl(url) : '';
    } catch {
      /* not an address yet: only dashboard-icons can answer */
    }
    if (!address) {
      await logos.icons.load();
      const iconName = logos.iconFor({ name, icon, url: '' });
      if (!iconName) return c.json({ src: null, source: 'monogram' });
      const r = await logos.resolve({ name, icon, url: 'http://invalid.' });
      return c.json(r.source === 'dashboard-icons' ? r : { src: null, source: 'monogram' });
    }
    return c.json(await logos.resolve({ name, icon, url: address }));
  });

  app.post('/api/uploads', bodyLimit({ maxSize: MAX_IMAGE_BYTES + FORM_BYTES, onError: (c) => c.json({ error: 'That image is over 2 MB.' }, 413) }), async (c) => {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return c.json({ error: 'No image was sent.' }, 400);
    try {
      const logo = logos.saveUpload(Buffer.from(await file.arrayBuffer()));
      return c.json({ logo, src: `/logos/${logo}` });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  app.get('/api/integrations', (c) => c.json(modules.map(definitionOf)));

  /** Which integration's app is at an address, asked of the app itself and without a key. `replied` is whether it said. */
  app.get('/api/integrations/detect', async (c) => {
    let address: string;
    try {
      address = normaliseUrl(c.req.query('url') ?? '');
    } catch {
      return c.json({ id: null, replied: false });
    }
    const replied = await detector.look(address);
    return c.json({ id: detector.appAt(address) ?? null, replied });
  });

  /** Test connection. A secret left empty is read from the saved service, at an address it has. */
  app.post('/api/integrations/:id/test', jsonOnly, async (c) => {
    const mod = modules.find((m) => m.id === c.req.param('id'));
    if (!mod) return c.json({ ok: false, error: 'No such integration.' }, 404);
    const { url, fields = {}, serviceId } = await jsonBody<{ url: string; fields?: Record<string, string>; serviceId?: string }>(c);
    const was = serviceId ? store.find(serviceId)?.service : undefined;
    try {
      const address = normaliseUrl(url ?? '');
      return c.json(await mod.test(contextFor(address, mergedFields(mod, fields, address, was), mod)));
    } catch (e) {
      return c.json({ ok: false, error: (e as Error).message });
    }
  });

  /**
   * An image a connected tile shows (a poster, a thumbnail). The server fetches it with
   * the service's saved key, so the browser never calls the service. The module checks
   * `ref`, which it put in its own data.
   */
  app.get('/api/live/:serviceId/image/:ref', async (c) => {
    const svc = store.find(c.req.param('serviceId'))?.service;
    const mod = svc?.integration && modules.find((m) => m.id === svc.integration!.type);
    if (!svc?.integration || !mod?.image || svc.kind === 'shut-down') return c.body(null, 404);
    try {
      const img = await mod.image(contextFor(liveAddress(svc), svc.integration.fields, mod), c.req.param('ref'));
      if (!img.type.startsWith('image/')) return c.body(null, 404);
      return c.body(img.body, 200, {
        'content-type': img.type,
        'cache-control': 'private, max-age=3600',
        'content-security-policy': "default-src 'none'; sandbox",
        'x-content-type-options': 'nosniff',
      });
    } catch {
      return c.body(null, 404);
    }
  });

  // ------------------------------------------------------------ files

  // Logos come from third parties and uploads: never let one run as a page on this origin.
  app.use('/logos/*', async (c, next) => {
    await next();
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cache-Control', 'public, max-age=86400');
  });
  app.use('/logos/*', serveStatic({ root: logos.dir, rewriteRequestPath: (p) => p.replace(/^\/logos/, '') }));

  if (clientDir && existsSync(join(clientDir, 'index.html'))) {
    const root = resolve(clientDir);
    app.use('/assets/*', serveStatic({ root }));
    app.use('/favicon.svg', serveStatic({ root }));
    app.use('/apple-touch-icon.png', serveStatic({ root }));
    const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
    app.get('*', (c) => {
      if (c.req.path.startsWith('/api/')) return c.notFound();
      // Not in another site's frame, where a click meant for that page could land on the board.
      c.header('Content-Security-Policy', "frame-ancestors 'self'");
      c.header('X-Frame-Options', 'SAMEORIGIN');
      c.header('X-Content-Type-Options', 'nosniff');
      return c.html(indexHtml);
    });
  }

  return app;
}
