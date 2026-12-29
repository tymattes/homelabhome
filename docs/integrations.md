# Adding an integration

An integration turns a plain tile into one that shows live data: Jellyfin's tile shows
who is watching what. Each one is a module of four small files, and adding one never
changes the form, the board or `services.yaml`. Jellyfin is the worked example; copy it.

The rules behind this are in [`design.md`](design.md) ("The integration contract" and
"Tiles"). The short version:

- **The address is shared.** A module never asks for it again. When the service has a
  secondary address, the module is given whichever of the two is an IP, then the secondary,
  so live data outlasts a proxy.
- **Secrets stay on the server**, and a saved one is only sent to an address the service
  already has. The browser never calls the service; the server does,
  and hands the page only what the tile draws. Images go through the server too.
- **Live data never decides the dot.** The dot is still the address check. A failed
  fetch shows on the tile in words, and the tile falls back to its plain self.
- **One size per integration**, `small` (2×1) unless the data really needs `large`
  (2×2). The tile never grows: what doesn't fit is counted ("+3 more") and opens in the
  expand panel over the board.

## The four files

For an app with id `<id>` (lower case, as in `pihole`, `uptime-kuma`):

| File | What it holds |
|---|---|
| `src/shared/integrations/<id>.ts` | The data type the server hands the tile. Only what the tile draws. |
| `src/server/integrations/<id>.ts` | The module: identity, fields, tile size, `test`, `fetch`, optionally `image`, `apiBase` and `close`. Listed in `src/server/integrations/index.ts`. |
| `src/client/integrations/<id>.tsx` | The view: `summary`, `Body`, and optionally `warn`, `more`, `Expanded` and `machines` (for an app with agents: each machine's name and whether it answers, which **Also runs on** tiles show). Listed in `src/client/integrations/index.ts` under the same id. |
| `test/<id>.test.ts` | The module against a fake of the app (`test/helpers/fake-service.ts`), and the view's small functions. |

`test/integrations.test.ts` fails if a module has no view, a view has no module, or a
field has no hint.

## 1. The data

Decide the question the tile answers ("who is watching what, and how far along") and
put only that in the type. Keep words the tile shows in the data where the server knows
them better (Jellyfin turns `AudioCodecNotSupported` into "audio codec not
supported").

## 2. The server module

```ts
export const myapp = defineModule<MyAppData>({
  id: 'myapp',
  name: 'My App',
  logo: 'myapp',                // a dashboard-icons name
  pitch: 'Connect it and the tile shows ….',
  fields: [{ id: 'apiKey', label: 'API key', kind: 'secret', required: true, hint: 'In My App: Settings › API, then Create.' }],
  tile: { size: 'small' },
  detect: {                     // is this app at the address? asked without a key
    page: (page) => /my app/i.test(page.title),
    ask: async (ctx) => (await ctx.json<{ app?: string }>('/api/public')).app === 'My App',
  },
  async test(ctx) {
    const info = await ctx.json<{ app?: string; version: string }>('/api/version', { headers: { 'X-Api-Key': ctx.fields.apiKey } });
    // The key worked, but on what? Only this app may be connected as this app.
    if (info.app !== 'My App') throw new IntegrationError("answered, but doesn't look like My App");
    return { ok: true, version: info.version };
  },
  fetch: {
    intervalSeconds: 30,
    async run(ctx) { … return data; },
  },
});
```

A field with `required: false` can be left out, and emptied again later. An empty secret keeps the
saved one instead, since the form never shows it.

An app that needs no key has `fields: []`, and the form then has a box to tick instead. Write its
`pitch` as "The tile can show …". ratgdo is the example.

What `ctx` gives a module:

- `ctx.json(path, options)` and `ctx.bytes(path, options)`: a request relative to the
  API base, accepting self-signed certificates, with an 8 s timeout. Every failure is
  thrown already in words ("key refused", "no reply", "not found: /api/x",
  "answered 500 to /api/x"), and the tile shows it as "can't read My App: key refused".
  Throw `IntegrationError` for your own.
- `ctx.socket(path)`: a WebSocket that carries JSON, for an app with no HTTP API to poll, with the
  same certificates, timeout and words. `socket.ask(message, isAnswer)` sends a message and gives
  the first one back that `isAnswer` says yes to. Keep it with `every(key, Infinity, …)`, close it
  in `close`, and look at `socket.open` before using it again: it never reconnects by itself.
  TrueNAS is the example. Ask something with `ctx.json` first: that says why there is no
  connection ("connection refused"), and a WebSocket doesn't.
- `ctx.every(key, seconds, fn)`: run `fn` at most every `seconds` for this service and
  reuse the last answer in between. Use it for what changes slowly (counts, versions,
  recently played) so the fast part of the fetch stays cheap.
- `ctx.forget(key)`: drop what `every` kept before its time, and get it back. For an app that
  signs in: keep the session with `every(key, Infinity, signIn)`, `forget` it on a 401 and
  sign in again once. An `IntegrationError` carries the `status` the app answered with.
- `ctx.fields`: the saved field values, secrets included. Nothing else ever sees them.

`detect` is how the form knows to offer the integration, whatever the service is called. Give
at least one of its two parts, and both if you can:

- `page(page)`: whether the home page (`title`, `html`) could be this app's. It is read once
  for all modules, so this is what keeps detection cheap as they grow. Keep it loose: titles
  can be customised.
- `ask(ctx)`: ask the app itself, when `page` said yes. Check for something only this app says:
  many apps answer every path with their own page, and forks share paths.

An app that hides who it is until you log in can still be connected with "Connect it anyway",
so `test` must make sure too: a connection is saved only if it passes. Throw or return an
error when the answer isn't this app's, even if the key worked.

Optional parts:

- `apiBase(address)`: where the API lives, when the tile opens somewhere else (Jellyfin
  opens `…/web/`; its API is the part before). The default is the address without its
  query or fragment.
- `secure: true`: the key must not travel in the clear. Everything on `ctx` then goes over HTTPS:
  `http://192.0.2.10` is asked at `https://192.0.2.10`, and an `http://` address with a port of
  its own is refused ("needs an https:// address"). `detect` still uses the address as it is, since
  it sends no key. (`ctx.fetch` and `ctx.address` are left as they are: don't send a key with them.)
- `image(ctx, ref)`: an image the tile shows. Put a `ref` (an item id) in the data; the
  page loads `/api/live/<service>/image/<ref>`, and the server calls `image`. Check
  `ref` strictly and refuse anything else.

- `close(ctx)`: hand back what the runs kept open. It is called with the runs' own `ctx`
  when the service is removed, stopped or changed and when the server stops, never during a
  run. Pi-hole signs out here. `test` has a `ctx` of its own, so it signs out itself.

Make the parts of a fetch the tile can live without non-fatal (`.catch(() => null)`),
so one failing endpoint doesn't blank the tile.

Check endpoint and field names against the app's own API document if it has one
(Jellyfin serves `/api-docs/openapi.json`), and against a real instance before the PR.

## 3. The view

```tsx
export const myappView = defineView<MyAppData>({
  summary: (d) => `${d.items.length} queued`,                 // the header's few words
  warn: (d) => d.stuck > 0,                                   // optional: the summary in orange
  more: (d) => moreLabel(d.items.length, 2),                  // "+3 more", or null
  Body: ({ data }) => …,                                      // what fits in the tile
  Expanded: ({ data, image }) => …,                           // the panel
});
```

The shared shell (`src/client/components/LiveTile.tsx`) draws everything else: the
whole tile as the link to the app, the logo and name, the dot, the expand button when
`more` gives a label, and the panel (anchored over the board, a sheet on a phone).

- A small tile's body has about 90 px of height under the header (about 60 on a phone).
  Two rows of a line and a bar is the most that fits, or three plain lines over a foot. For a
  row that has to go when the tile is low, use a size container (`.pt-tile`): the height also
  depends on the window and on whether addresses are shown.
- A body can open the panel from its own content too, with an `ExpandButton` that calls
  the `expand` it is handed (Jellyfin's "Recent"). Nothing else in a body takes a click: the
  rest of the tile opens the app.
- Show the exceptions and count the rest. Sort what matters first (Jellyfin lists
  transcodes first).
- Colours come from the theme: purple for the ordinary, orange (`var(--warn)`) for "worth
  a look", cyan (`var(--info)`) for news, red only for broken. Every state also says so
  in words.
- `src/client/integrations/format.ts` has `timeLeft`, `ago`, `lengthOf`, `lengthAgo`, `count` and
  `moreLabel`. Add to it rather than writing another.
- Class names are prefixed with the id (`jf-` for Jellyfin), in `styles.css` under
  "an enriched tile".

## 4. The test

```ts
const svc = await fakeService({ 'GET /api/version': { app: 'My App', version: '2.1' }, 'GET /api/queue': [...] });
const data = await myapp.fetch.run(contextFor(svc.url, { apiKey: 'k' }, myapp));
expect(svc.requests[0].headers['x-api-key']).toBe('k');
```

Cover: `detect` saying yes to the app and no to another, and `test` refusing another; the test connection and the key header; "key refused" on a 401; the data shape
from a realistic answer; what `every` keeps; that the tile still draws when the extras
fail; `image` refusing a bad ref; the view's `summary` and `more`. For an app on a WebSocket, or one
that needs HTTPS, `test/helpers/fake-socket-service.ts` is the fake.

## 5. The design

Note in [`design.md`](design.md) what the tile and its panel show, and why, and add the app to
[`live-tiles.md`](live-tiles.md) and the README's list. Then try it against the real app
(`npm run dev` with your board in `data/`) and open a PR.
