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
- **Two views**: Apps is what you can open, by section. Hosts is every service, on the machine it runs on.
- **Search** filters the board as you type, by name, section, host, IP or address. Press `/`,
  type, and Enter opens the outlined tile.
- **[Live tiles](docs/live-tiles.md)** for Dozzle, HDHomeRun, Homebridge, Jellyfin, Pi-hole,
  Portainer, ratgdo, TrueNAS, UniFi Network and Uptime Kuma: what is playing, which containers are
  in trouble, whether the garage door is shut.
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
volume. Its addresses are made up, so its tiles say "no reply": **Clear the demo**, above it, takes
it off and keeps anything you have added. Then **Add service**, or
[start with your own board](#start-with-your-own-board).

Give services the server's IP address, not `localhost`: to HomeLabHome that is its own container.

To keep `/data` in a folder instead of a volume, make the folder first and give it to user 1000,
which the container runs as (`mkdir data && sudo chown 1000 data`). Docker would make it as root,
and HomeLabHome then can't start.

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

If it is opened by a domain name of your own, set `ALLOWED_HOSTS` to that name
([why](#security)). Names ending in `.lan`, `.local`, `.home.arpa` or `.internal` work without.

It is best opened by its IP all the same, so that it is there when the proxy isn't.

## Configuration

### On the page

**Edit board** is where the board changes:

- Drag tiles, sections and hosts to move them. **Done** keeps the moves and **Undo moves** puts
  them back; everything else is saved as you do it.
- Click a tile to change it, the board's name to rename it, or the pen on a section to rename that.
- **Optimize layout** rearranges the view you are in to fit the window with little blank space.
  Every service stays in its section and on its host, and nothing is saved until **Done**.
- Add a service, or manage the hosts.

A phone and an empty board have no edit mode, so Add service, Rename and Hosts are in the gear's
menu there.

The **gear** has the theme, which addresses the tiles write out, and backup and restore. A
restore shows what the file holds before it changes anything, and first copies the current
`services.yaml` to `backups/` on the volume, keeping the last 10.

### Environment variables

| Variable | Default | |
|---|---|---|
| `PORT` | `7171` | The port inside the container. If you change it, change the second number under `ports:` too |
| `CHECK_INTERVAL_SECONDS` | `60` | How often each address is requested: a plain number, 10 to 86400. A lower one is raised to 10 |
| `ALLOWED_HOSTS` | | Domain names HomeLabHome may be opened by, separated by commas: `home.example.com`, or `*.example.com` for all under it. Not needed for an IP, a name with no dots or a local one (`.lan`, `.local`, `.home.arpa`, `.internal`, `.home`). `*` allows any, which turns this protection off |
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
| `url` | Needed, unless `page` is `false`: the main address. `http://` is assumed if you leave the scheme out |
| `secondary` | Another way to reach the same app, such as its IP and port ([below](#two-addresses)) |
| `kind` | `tracked`, the default, is checked. `stopped` is on your network but off on purpose. `external` is off your network. Neither of those is checked |
| `check` | `check: false` is written beside `stopped` and `external` for older versions. On its own it means `external` |
| `page` | `false` for one with no page to open ([below](#a-service-with-no-page)) |
| `icon` | A [dashboard-icons](https://dashboardicons.com) name, when the logo found is the wrong one |
| `logo` | An uploaded image. The form sets it |
| `host` | The host it runs on, by name. Left out, it is placed by its address. Dragging its tile to another host in the Hosts view sets it |
| `hostOrder` | Its place on its host's card, from 1. Dragging it in the Hosts view, or Optimize layout there, sets it. Left out, it goes after those with one |
| `also` | Other hosts it has a part on, such as an agent ([below](#an-app-on-more-than-one-host)) |
| `integration` | [Live data](docs/live-tiles.md), below |

**`integration:`** has a `type` and that app's key, if it needs one. The form fills it in, and
tests the connection. [Live tiles](docs/live-tiles.md) has each app's keys and where to find them.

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

### An app on more than one host

Some apps have a page on one machine and an agent on others: Dozzle, Portainer, Tailscale. Give
the service its other hosts under **More options › Also runs on** in its form, or as `also:`

```yaml
      - name: Dozzle
        url: http://192.0.2.10:8080
        also:
          - host: Docker Pi
            as: agent
            port: 7007
```

| Key | |
|---|---|
| `host` | Needed: a host's name |
| `as` | What runs there, on the tile under the name. Left out, it says "agent" |
| `port` | The TCP port it listens on there, which says whether it is up. Left out, it says "not checked" |
| `hostOrder` | Its place on that host's card. Dragging it there sets it |

These tiles are in the Hosts view only: a small one on each of those hosts, which opens the app.
Apps still has one. The tile is up while that port accepts a connection at the host's address
(or, for a box with none, at that of the host it is inside), so the agent has to publish it on the network.
Nothing is sent to it, and an open port doesn't prove the app can use the agent. Dozzle's agent is on 7007
and Portainer's on 9001. Two separate installs, such as two Pi-holes, are two services.

### A service with no page

Something that works in the background, such as Caddy or Watchtower, can have a tile too, in the Hosts view only. Under **More options**, tick **No page to
open** in its form, or add `page: false`

```yaml
      - name: Caddy
        url: http://192.0.2.11
        page: false
```

The tile says "no page" and isn't a link. What `url` holds decides its status:

| `url` | |
|---|---|
| `http://192.0.2.11` | Checked like any other: any HTTP reply is up. For a reverse proxy, its IP on port 80 is the surest, as HTTPS on a bare IP often fails |
| `tcp://192.0.2.11:1883` | Up while that port accepts a connection, for something that doesn't speak HTTP, such as a database or an MQTT broker |
| left out | Not checked, and the tile says so. Set `host:` too, as there is no address to place it by |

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
- It answers only to its IP, local names and those in `ALLOWED_HOSTS`. Otherwise a website could
  point its own name at your server and read the board, keys included, through your browser (DNS rebinding).
- Another site can't show it in a frame.
- A key is never passed on when an app redirects to another host.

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
