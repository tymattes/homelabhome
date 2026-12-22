# homelabhome

A self-hosted dashboard for a homelab: every service as a tile, with the ones worth
watching showing live data in place. Intended to run in Docker on the LAN.

Homelab first — Proxmox/TrueNAS, Portainer, Home Assistant, Jellyfin, Pi-hole, UniFi
and the rest — with off-site services (Vercel, Supabase, Tailscale, GitHub) in a
smaller launcher alongside them.

## Status

**v1 is built**: one board of logo tiles, each checked by HomeLabHome itself. Live tiles
have started: **Jellyfin** is the first integration (what is playing, who is watching and
why a stream is transcoding). The rest of what the design marks *Later* is still design
only.

## Running it

```sh
docker compose up -d --build
```

Then open <http://localhost:7171>. The first start writes `services.yaml` to the `/data`
volume; edit it there or from the board's Add service and Edit. Logos are cached next
to it in `/data/logos`. Unless you give it your own board (below), that first
`services.yaml` is a demo board: 23 common self-hosted apps at documentation addresses
(`192.0.2.x`, `*.example.lan`), so none of them answer and most dots read "no reply".

The gear beside Edit opens Settings: rename the board, choose which addresses the tiles
write out (none, the name, the IP or both), and Backup, which downloads the whole board as one JSON file (services, integration
keys and uploaded logos, so keep it somewhere safe) and restores one. A restore shows what
the file holds before it changes anything, and copies the current `services.yaml` to
`/data/backups/` first, keeping the last 10.

### Behind a reverse proxy

A service opened by a name that goes through a proxy (Caddy, Traefik, nginx) can also have
a **direct address**, the app's own IP and port:

```yaml
      - name: Jellyfin
        url: https://jellyfin.example.lan
        direct: http://192.0.2.10:8096
```

Both are checked. The direct address decides whether the app is up, since a proxy answers
502 for an app that is gone. While the name gives no reply or a 502, 503 or 504, the tile
says "via IP" and opens the direct address; when that happens to several at once, a line
under the top bar says the proxy or DNS looks down. HomeLabHome itself is best opened by
its IP, so that it is there when the proxy isn't.

| Setting | Default | |
|---|---|---|
| `PORT` | `7171` | |
| `DATA_DIR` | `/data` | `services.yaml` and the logo cache |
| `CHECK_INTERVAL_SECONDS` | `60` | how often each address is requested |
| `SEED_BACKUP` | | a backup file to fill an empty volume from (below) |
| `SEED_FILE` | | a `services.yaml` to fill an empty volume from (below) |

### Your own board on an empty volume

When `DATA_DIR` has no `services.yaml`, the first start writes one from, in order:

1. **`SEED_BACKUP`**, if set: a backup file, the JSON that gear › Backup (or
   `GET /api/backup`) downloads. The services, their sections, integration keys and
   uploaded logos all come across.
2. **`SEED_FILE`**, if set: a `services.yaml`, copied as it is.
3. Otherwise the demo board.

Both files are only read, so mount them read-only. Once `services.yaml` exists they are
never read again: the volume is the board from then on, and taking the variable away
changes nothing. If a variable is set but its file is missing or isn't a board,
HomeLabHome stops with the reason rather than writing the demo board in its place.

```yaml
    volumes:
      - homelabhome-data:/data
      - ./board.json:/seed/board.json:ro
    environment:
      SEED_BACKUP: /seed/board.json
```

Keep your own board files in `local/`, which git ignores. To develop against a copy of
a running board:

```sh
npm run board:pull -- http://<server>:7171   # saves local/board.json, seeds ./data from it
npm run dev                                   # shows that board
```

`board:pull` leaves an existing `./data` alone; add `--replace` to move it aside to
`data.before-<time>/` first. The address is only an argument, so it never ends up in a
tracked file.

To develop: `npm install`, then `npm run dev` (the server on 7171 with `./data`, the page
on <http://localhost:5173>). `npm test` and `npm run typecheck` check it; CI runs both
on every pull request. One of the tests reads every tracked file and fails on a private
or LAN address (10/8, 172.16/12, 192.168/16, 100.64/10, a `.lan` or `.local` name):
examples use `192.0.2.x` and `*.example.lan`, and real boards stay in `local/`.

| Path | What it is |
|---|---|
| `src/server` | Hono: `services.yaml` (`store.ts`), the address check (`status.ts`), logos (`logos.ts`), backup and restore (`backup.ts`), the API (`app.ts`) |
| `src/client` | React: the board, its tiles, the add/edit window and the restore window |
| `src/shared` | Types both sides use, and the integration contract |
| `src/server/integrations`, `src/client/integrations`, `src/shared/integrations` | Integration modules, one per app: Jellyfin so far. [docs/integrations.md](docs/integrations.md) says how to add one |

## Deploy with Portainer

Every push to `main` runs `.github/workflows/image.yml`, which builds the image for
`linux/amd64` and `linux/arm64` and publishes it to `ghcr.io/<owner>/<repo>`, named after
the repository it runs in, tagged `latest` and with the short commit SHA (e.g.
`:46ae330`). Pull requests build both platforms without publishing. A manual run
(Actions › image › Run workflow) publishes unless "push" is unticked.

The image holds nothing of yours: its only board is the demo one, and your own lives on
the volume. GitHub makes a new package private; make it public (the package's Package
settings › Change visibility) and Portainer can pull it without a token. Portainer pulls
over outbound HTTPS. Nothing calls into the LAN, so there is no webhook and no
auto-redeploy.

### First deploy

1. **A token Portainer can pull with** (only for a private package). On GitHub, Settings › Developer settings ›
   Personal access tokens › Tokens (classic) › Generate new token (classic), with only
   the `read:packages` scope.
2. **The registry in Portainer.** Registries › Add registry › Custom registry: name
   `ghcr`, URL `ghcr.io`, Authentication on, username your GitHub login, password the
   token.
3. **The stack.** Stacks › Add stack, name `homelabhome`, Web editor, and paste
   [`deploy/portainer-stack.yml`](deploy/portainer-stack.yml). Under Environment
   variables add `HOMELABHOME_IMAGE` = `ghcr.io/<owner>/<repo>:latest`. Deploy the stack.
4. **Your board.** A new volume starts with the demo board. To bring an arranged board
   over, either restore a backup on the new one at `http://<server>:7171` (gear ›
   Backup › Restore), or seed the empty volume from it on the first start with
   `SEED_BACKUP` (the commented lines in the stack file, and "Your own board on an
   empty volume" above).

### Updates

Merge to `main` and wait for the **image** run to finish. Then in Portainer: Stacks ›
homelabhome › Editor › **Update the stack**, with **Re-pull image** on. The board is on
the `homelabhome-data` volume and is kept. To go back to an earlier build, set `HOMELABHOME_IMAGE`
to `ghcr.io/<owner>/<repo>:<sha>` and update the stack.

### A server with no internet

Build or pull the image on a machine that has internet, save it to a file, and load it
on the server:

```sh
# On a machine with Docker, from this checkout (use linux/arm64 for an arm64 server):
docker buildx build --platform linux/amd64 -t homelabhome:latest --load .
docker save homelabhome:latest | gzip > homelabhome.tar.gz

# Copy homelabhome.tar.gz to the server, then on the server:
gunzip -c homelabhome.tar.gz | docker load
```

Portainer can load it too: Images › Import, and upload the file. Then set `HOMELABHOME_IMAGE` to
`homelabhome:latest` and deploy or update the stack with **Re-pull image off**, so
Portainer uses the loaded image instead of asking a registry for it.

## Design

Start with **[`design/README.md`](design/README.md)**. Its first section is v1, the
scope built here; the rest is the fuller design kept for later: theme tokens, the
tile catalogue, and the integration tiers with illustrative probe results. The
wireframes themselves are in `design/wireframes/`.

### What's in `design/`

| Path | What it is |
|---|---|
| `design/README.md` | Theme tokens, tile catalogue, integration tiers, the decisions and why |
| `design/wireframes/` | The v1 board, tile and add/edit form, wide and on a phone, plus the Later artboards: first run, the board with live tiles, settings, the pre-v1 phone layout and the tile catalogue. `design/README.md` has the tables |
| `design/wireframes/canvas.json` | Board positions, sizes and the sticky notes, which carry the open questions |

The `.dc.html` files are authored for the design canvas runtime and reference a
`support.js` that isn't in the repo, so they don't render standalone in a browser.
Read them as design source — the markup, inline styles and data shapes are real and
directly portable. The canvas link in `design/README.md` shows them rendered.

## Shape of it

**v1** is a launcher and nothing more:

- **One board** of sections, every service a 1×1 tile: its name, its logo and a status
  dot. A click opens its address, and that is all a click does.
- **HomeLabHome checks each address itself** once a minute. No Uptime Kuma is needed.
- **Services are data**, kept in one file and edited from one small form.
- **No account, anywhere.** It runs on the LAN: no sign-in, no avatar, no user menu.

**Later**, one piece at a time:

- **More live tiles.** Picking a service's type asks for its API key, and its tile
  becomes a 2×1 (or 2×2) tile of live data; what doesn't fit opens in a panel over the
  board. Enrich a tile only when its data answers a question you'd otherwise open the
  app for. Adding a service of an existing type never requires code; adding a type is
  one module ([docs/integrations.md](docs/integrations.md)). Jellyfin is done.
- **Uptime Kuma** as an optional, better source of status.
- Notifications, off-site services and search, when they are missed.
