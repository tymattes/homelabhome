# HomeLabHome

A self-hosted dashboard for a homelab: every service is a tile with its logo, a link and
whether it answers. Tiles for apps HomeLabHome knows can show live data too. It runs as one
Docker container, on your own network.

![The demo board: 23 services in four sections, each with its logo and a status dot](docs/images/board.png)

*The demo board. Its addresses are made up, and so are the statuses in this picture: on a
fresh install most of its tiles say "no reply".*

- **It checks each address itself**, once a minute. Up is a green dot; anything else says so
  in words.
- **Logos are found for you**, from the service's name or from the app itself.
- **Group by category or by host**: the same tiles by section, or by the machine they run on.
- **Search** filters the board as you type, by name, section, host, IP or address. Press `/`.
- **Live tiles** for Jellyfin (what is playing, and why a stream is transcoding), Pi-hole 6
  (whether it is blocking, and how much), Portainer 2 (which containers are in trouble,
  and why), TrueNAS 24.10 or later (the room left in each pool, and what is wrong), Uptime
  Kuma 1.21 or later (which monitors are down), UniFi Network on a UniFi OS console (who is on,
  and which devices are offline), a ratgdo garage door controller with the HomeKit firmware
  (whether the door is shut), HDHomeRun (which tuners are free), Homebridge with its UI 5
  (whether it and its child bridges are running, and which updates are waiting) and Dozzle 11.3
  or later (which containers are logging errors, and since when).
- **Two addresses per service**, for an app behind a reverse proxy: the tile opens the first
  that works.
- **Everything is in one file**, `services.yaml`. Edit it by hand or from the page.
- **Backup and restore** as one JSON file. Dark and light, desktop and phone.

It has no sign-in, so it is only for a trusted home network. Read [Security](#security) first.

## Install

You need Docker with Compose. The image is built for `linux/amd64` and `linux/arm64`.

```sh
curl -fLO https://raw.githubusercontent.com/tymattes/homelabhome/main/deploy/compose.yml
docker compose up -d
```

Then open `http://<your server>:7171`. The first start puts a demo board in the `/data`
volume. Change it with **Edit board** in the top bar, or
[start with your own](#start-with-your-own-board).

### Portainer

Stacks › Add stack › Web editor: paste [`deploy/portainer-stack.yml`](deploy/portainer-stack.yml)
and deploy it.

### Update

```sh
docker compose pull && docker compose up -d
```

In Portainer: Stacks › homelabhome › Editor › **Update the stack**, with **Re-pull image** on.
The board is on the volume and is kept.

`latest` follows the `main` branch. To stay on one build, use a version tag (such as `v1.2.3`,
once there are releases) or a short commit SHA in place of `latest`. Download a backup (gear ›
Backup) before going back to an older version: it may not know everything in a newer file.

### A server with no internet

Build the image on a machine that has it, from a checkout, and carry it over:

```sh
docker buildx build --platform linux/amd64 -t homelabhome:latest --load .   # or linux/arm64
docker save homelabhome:latest | gzip > homelabhome.tar.gz
# on the server:
gunzip -c homelabhome.tar.gz | docker load
```

Then use `homelabhome:latest` as the image. In Portainer that is Images › Import, then
`HOMELABHOME_IMAGE` set to it, with **Re-pull image** off.

### Behind a reverse proxy

HomeLabHome needs a host name or port of its own: it can't run under a sub-path such as
`example.com/home/`. The proxy has to pass the `Host` header on unchanged, or changes made
from the page can be refused as coming from another site. Caddy and Traefik do so already; nginx needs

```nginx
proxy_set_header Host $http_host;
proxy_buffering off;   # updates are pushed to the page as they happen
```

It is best opened by its IP all the same, so that it is there when the proxy isn't.

## Configuration

### On the page

**Edit board** is where the board changes: drag tiles, sections and hosts, click a tile to change it,
click the board's name to rename it or the pen on a section to rename that, add a service, or manage its hosts. **Done** keeps the
moves and **Undo moves** puts them back; everything else is saved as you do it. A phone and an
empty board have no edit mode, so Add service, Rename and Hosts are in the gear's menu there.

**Optimize layout**, in edit mode, rearranges the cards and tiles to fit the window you are
in on one screen, with as little blank space in the cards as it can. Every service stays in its section and on its host, each view
is arranged on its own, and nothing is saved until **Done**.

The **gear** has the theme, which addresses the tiles write out, and backup and restore. A
restore shows what the file holds before it changes anything, and first copies the current
`services.yaml` to `backups/` on the volume, keeping the last 10.

### Environment variables

| Variable | Default | |
|---|---|---|
| `PORT` | `7171` | The port inside the container. If you change it, change the second number under `ports:` too |
| `CHECK_INTERVAL_SECONDS` | `60` | How often each address is requested: a plain number, 10 to 86400. A lower one is raised to 10 |
| `DATA_DIR` | `/data` | Where everything is kept: `services.yaml`, `logos/`, `backups/`, and `apps.json`, which app was found at each address |
| `SEED_BACKUP` | | A backup file to fill an empty volume from ([below](#start-with-your-own-board)) |
| `SEED_FILE` | | A `services.yaml` to fill an empty volume from |

An empty value is the same as none. One that makes no sense stops the start, with the reason
in the log.

### services.yaml

It is on the volume, at `/data/services.yaml`. Changes made by hand show up within a couple
of seconds. If the file can't be read, the last good board stays and the log says why.

```yaml
name: My homelab
addresses: both
hosts:
  - name: NAS
    address: 192.0.2.10
    detail: TrueNAS, 4-bay
  - name: Apps
    in: NAS
sections:
  - name: Media
    columns: 2
    services:
      - name: Jellyfin
        url: https://jellyfin.example.lan
        secondary: http://192.0.2.10:8096
        host: Apps
        integration:
          type: jellyfin
          apiKey: your-key
      - name: Old NAS
        url: 192.0.2.12
        check: false
        kind: stopped
```

**At the top**

| Key | |
|---|---|
| `name` | The board's name, in the top bar and the browser tab |
| `addresses` | Which addresses the tiles write out: `main`, `secondary` or `both`. Leave it out for none |
| `hosts` | The machines, for the Hosts view. Optional |
| `hostColumns` | The Hosts view's columns, each a list of the cards in it by name, such as `[[NAS], [Mini PC, Off network]]`. Dragging a host's card, or Optimize layout, sets it; take it off to have the columns worked out |
| `sections` | The cards, in order |

**A section**

| Key | |
|---|---|
| `name` | Needed |
| `columns` | How many tiles across it would like to be, 1 to 4. The board may draw it wider or narrower to fit the window. Optimize layout sets it |
| `lane` | Which column of the board it sits in, from 1. Dragging a section, or Optimize layout, sets it on all of them; take it off all of them to have the columns worked out |
| `services` | Its tiles, in order. A section with none isn't shown |

**A service**

| Key | |
|---|---|
| `name` | Needed |
| `url` | Needed: the main address. `http://` is assumed if you leave the scheme out |
| `secondary` | Another way to reach the same app, such as its IP and port ([below](#two-addresses)) |
| `kind` | `tracked`, the default, is checked. `stopped` is on your network but off on purpose. `external` is off your network. Neither of those is checked |
| `check` | `check: false` is written beside `stopped` and `external` for older versions. On its own it means `external` |
| `icon` | A [dashboard-icons](https://dashboardicons.com) name, when the logo found is the wrong one |
| `logo` | An uploaded image. The form sets it |
| `host` | The host it runs on, by name. Left out, it is placed by its address. Dragging its tile to another host in the Hosts view sets it |
| `hostOrder` | Its place on its host's card, from 1. Dragging it in the Hosts view, or Optimize layout there, sets it. Left out, it goes after those with one |
| `integration` | Live data, below |

**`integration:`** has a `type` and that app's key, if it needs one. The form fills it in, and tests the
connection, when it finds one of these apps at the address:

| `type` | Key | Where to find it |
|---|---|---|
| `dozzle` | `username`, and `password` if it has a sign-in | Best a user of its own in Dozzle's `users.yml`, with `roles: none`, which can read logs and nothing else. Left empty, `roles` gives every permission. It works with Dozzle's own sign-in, or none |
| `hdhomerun` | None | |
| `homebridge` | `username`, `password` | Best a user of its own: User Accounts › Add User, with Administrator off, which can read all the tile needs. A user with 2FA on can't be used, as Homebridge asks for a code at every sign-in |
| `jellyfin` | `apiKey` | Dashboard › API Keys |
| `pihole` | `password` | Pi-hole 6, Settings › Web interface / API, in Expert mode › Configure app password |
| `portainer` | `token` | My account › Access tokens. It can do whatever its user can; HomeLabHome only reads |
| `ratgdo` | None | It needs "Protect sensitive status values" off in ratgdo's settings, as it is unless you turned it on |
| `truenas` | `apiKey` | [Below](#a-truenas-key-that-can-only-read). It is only sent over HTTPS |
| `unifi` | `apiKey`, and `site` if there are several | In UniFi Network's settings, under Integrations. It can change things in UniFi too, though HomeLabHome only reads with it. It is only sent over HTTPS |
| `uptime-kuma` | `apiKey` | Settings › API Keys › Add API Key. It can only read the metrics, which then no longer open with your user name and password |

#### A TrueNAS key that can only read

**On 25.04 or later**, a key can do what its user can, so make a user for it:

1. Credentials › Groups: add a group with the **Read-Only Administrator** privilege.
2. Credentials › Users: add a user in that group.
3. On that user's row, View API Keys › **Add**.

**On 24.10**, a key made on its pages can do anything. One that can only make the four calls the tile
needs is made in its shell, as an administrator. The answer holds the key, which is shown once:

```sh
midclt call api_key.create '{"name": "homelabhome", "allowlist": [
  {"method": "CALL", "resource": "alert.list"},
  {"method": "CALL", "resource": "pool.query"},
  {"method": "CALL", "resource": "pool.dataset.query"},
  {"method": "CALL", "resource": "system.info"}]}'
```

Updating to 25.04 or later revokes a key like that, so make a new one then, as above.

**The key only travels over HTTPS**, as TrueNAS revokes one that arrives without it. An address such
as `http://192.0.2.10` is asked at `https://192.0.2.10`, and its self-signed certificate is fine. If
HTTPS is on another port, give that address: `https://192.0.2.10:8443`. Behind a proxy, add
TrueNAS's own IP as the secondary address: a proxy that passes the key on over HTTP gets it
revoked too, and HomeLabHome can't tell.

**A host**

| Key | |
|---|---|
| `name` | Needed, and used once |
| `address` | Its IP or hostname. Services at that address go there by themselves |
| `detail` | Shown beside the address |
| `in` | The host it sits inside, drawn as a box within it |

Older names still work, and are changed to the new ones by the next save from the page:
`direct:` for `secondary:`, `kind: shut-down` for `stopped`, and `addresses: name` or `direct`
for `main` or `secondary`.

### Two addresses

Behind a proxy (Caddy, Traefik, nginx), give a service its own IP and port as `secondary:`.
Both are checked. The tile is up if either works and opens the first one that does; when that
is the secondary, it says "2nd address". One exception: a 502, 503 or 504 from the main address
doesn't count as working unless the secondary gives one too, since it usually means the proxy
can't reach the app. The two can be in either order.

### Which host a service goes to

The first of these that fits:

1. its own `host:`, if there is a host of that name;
2. **Off network**, if it is external;
3. the host whose `address` is in its `url:` or `secondary:`. If they match two hosts, an IP
   beats a name, and then `secondary:` beats `url:`;
4. **Unplaced**.

Names are never looked up: behind a reverse proxy they would all lead to the proxy. So a
service opened by a proxied name needs its IP as `secondary:`, or a `host:`. Hosts with nothing
on them aren't drawn. A `host:` or `in:` that names no host is ignored and kept in the file.

### Start with your own board

When the volume has no `services.yaml`, the first start writes one from, in order:

1. **`SEED_BACKUP`**: a backup file, from gear › Backup. Services, hosts, keys and uploaded
   logos all come across.
2. **`SEED_FILE`**: a `services.yaml`, copied as it is.
3. Otherwise the demo board.

```yaml
    volumes:
      - homelabhome-data:/data
      - ./board.json:/seed/board.json:ro
    environment:
      SEED_BACKUP: /seed/board.json
```

Once `services.yaml` exists they are never read again. If one is set but its file is missing
or isn't a board, HomeLabHome stops with the reason. On a board that is already running, use
gear › Restore from backup instead.

### Logos

A logo is looked for in the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons)
set by the service's name, then at the app itself. Failing both, the tile shows initials. An
uploaded image overrides all of it.

The dashboard-icons set comes from the jsDelivr CDN (`cdn.jsdelivr.net`). The server fetches
it, not your browser, and asks for icons by name; no address of yours is sent. What it finds is
kept on the volume, so without internet the logos you have stay, and a new service gets the
app's own icon or its initials until the CDN can be reached.

### Limits

- **Saving from the page rewrites `services.yaml`.** Comments are lost, except those at the
  top of the file, and so are keys HomeLabHome doesn't know, sections with no services, and
  services with no name or no address.
- **No sub-path.** It has to be at the root of its host name or port.

## Security

**HomeLabHome is for trusted home networks only. Never expose it to the internet**, by a port
forward, a tunnel or a public reverse proxy. To reach it from outside, use a VPN.

There is no password and no accounts, on purpose. **Anyone who can reach the port can change
the board, and can download every key saved in it, in plain text**, since a backup holds them.
Treat a backup file, and the volume, as you would the keys themselves.

What it does do:

- Saved keys are never shown on the page, and the browser never talks to your apps: the server
  does.
- A saved key is only sent to an address the service already has. At a new one you enter it again.
- Requests that come from another website are refused, so a page someone on your network opens
  can't change the board behind their back.

It accepts self-signed certificates from your services, without checking who signed them.

## Development

```sh
npm install
npm run dev     # the page on http://localhost:5173, the server on 7171
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the checks to run and where the code is.
[docs/integrations.md](docs/integrations.md) says how to add a live tile, and
[docs/design.md](docs/design.md) what was decided and why. `docker compose up -d --build`
runs the image built from a checkout.

[MIT licensed](LICENSE).
