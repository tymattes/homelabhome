# HomeLabHome — history

What was replaced, and what was planned and never built. None of this describes HomeLabHome as
it is: [`design.md`](design.md) does. It is kept for the reasons, so the same ground isn't
covered twice.

## Replaced

- **"A launcher and nothing more"** (v1, 2026-12-18). Every tile was one size and live data was
  for later. Jellyfin's tile, on 2026-12-20, was the first to go further.
- **A check that was on or off.** "Off" showed no dot at all. The kinds (tracked, stopped,
  external) replaced it, and an old `check: false` reads as external.
- **The "direct address"** (2026-12-21, for a day). This was the app's own IP and port, and it
  alone decided up or "no reply". Nobody would guess that from a form. It became the secondary
  address, and in `services.yaml` `direct:` became `secondary:`.
- **One line for a failed proxy.** An amber line under the bar said the proxy or DNS looked down
  when several names failed at once. It was a guess. A failed proxy now shows as many
  "2nd address" pills.
- **Categories and Hosts, the same tiles grouped two ways** (until 2026-12-29), with "Group by" in the
  switch. A service with no page had a tile in both and needed a web address, so a reverse proxy was on the
  board but an updater couldn't be. Categories became Apps, what can be opened, and Hosts became every service.
- **What the view shows, written beside the board's name** (2026-12-29, for two days). It read as a tagline for the
  board, at the far end of the bar from the switch it described. The switch's tooltips already said it.
- **`shut-down`, `name` and `direct` in `services.yaml`**, now `stopped`, `main` and
  `secondary`. The page never used the older words.
- **Offering live data by the service's name.** A Jellyfin called "Media Server" could never be
  connected. Then it was a list on every service, which offered Jellyfin for apps that aren't.
  Now the app at the address is asked.
- **Moving a card with buttons in its header**, one place at a time (dropped 2026-12-18), and
  keeping only the order, with the columns always worked out, which left wide screens with every
  card in a row along the top.
- **"Cancel" in edit mode**, which read as undoing everything, when only the moves went back. It
  is now Undo moves.
- **An opaque backdrop behind windows**, which hid the board you were adding to (dropped in v1.1).
- **Edit board in the gear's menu** (2026-12-21, for a day), which hid the way to change the board
  behind a gear that otherwise holds settings. Before the gear there was a ⋯, which didn't say
  where restore was.
- **Tile sizes to pick from.** The earliest catalogue had a shape for each kind of data (big
  state, proportion, two-way flow, …). The next offered every integration in two sizes. Now each
  has the one its data fills.
- **Large tiles for Jellyfin, Portainer and TrueNAS.** Jellyfin's posters and devices moved to the panel.
  Portainer's was drawn large twice: with the containers' states it was half empty, and filling
  it took old news. TrueNAS's had meters for the processor, memory and pool; without the first two
  it fits a small one.
- **A grid of 6 columns and 88px rows, 12px apart.** Tiles are now square, and sized to the window.

## Plans from before v1, not built

These were worked out in the fuller design from before v1, which had a sidebar of
categories and a rail for notifications and off-site services. Where a line describes something HomeLabHome
does have, `design.md` says how it works now.

**Two layers, not one.** Every service gets an up/down dot; only some earn a live tile.
*Superseded for v1:* this used to say the dot layer comes from **Uptime Kuma and only
from Kuma**, with HomeLabHome opening no sockets of its own, so the empty board led with
connecting Kuma. v1 checks each address itself instead, and Kuma becomes optional and
later. The Kuma decisions below describe that later version.

**Two questions, two sources.** *Is it up* comes from Kuma. *What is it doing* comes
from the service's own API, which is what picking a service type asks for. Connecting
Jellyfin fills its tile; it does not give it a dot.

**A tile finds its monitor by address.** Connecting Kuma takes a host, a port and an
API key, read-only against `/metrics`. A service then takes the monitor watching the
same host and port, with no per-service setup. The connect window only asks about the
ones that rule cannot settle (a ping monitor with no port, a monitor on a hostname
rather than the IP) and counts the rest. On an empty board there is nothing to match,
so it lists what Kuma found instead.
Kuma can also be placed on the board as a tile of its own from the same window.

**Enrich a tile when its data answers a question you'd otherwise open the app for.**
Garage door qualifies (is the door shut?). IT Tools doesn't (it's up — so what).

**Every tile opens its app, and that is all a click does.** Tiles do not expand and
nothing opens over the page. A drill-down over a dimmed board was drawn and then
removed, so what a tile shows on the board is all HomeLabHome shows; the rest lives in
the app.

**Search and categories filter the board in place.** Typing a query, or picking a
category in the sidebar, removes the tiles that do not match. The ones left keep their
size and their section, and a section with nothing left goes too. Neither one switches
to a list of results or to a different layout.

**Notifications expand out of the rail, not onto a page of their own.** One button in
the panel header widens the panel leftward over the right side of the board, and the
same spot collapses it. The board is not dimmed and the sidebar, top bar and search
keep working. The log scrolls inside the panel rather than paging, and keeps 30 days.
A panel that pushed the board narrower was rejected because every tile
would reflow on each toggle.

**The rail splits evenly between Notifications and Off-site.** Off-site tiles use the
room the same way live tiles do, and what a service holds can be opened on its own.
With four or fewer projects each one is a chip that links to it. With more, each is a
pip and only the exceptions (a key about to expire, a new release) are named and
linked, with the rest counted. The tile's header still opens the service itself. A
menu opening from the tile was rejected as one more click and one more pop-over.

**An outage is not announced above the tiles.** The Your services panel never carries
a banner. A down tile shows it with its red dot, and the notifications rail tells it in
time order. That is the whole treatment, so there is no separate bad-day board.

**Sections follow the usual homelab split**: Network, Home Automation, Hosting/NAS, Tools.
They are chosen during setup and are editable afterwards, so they are data, not fixed.

**No account, anywhere.** It runs on your LAN, so there is no sign-in, no avatar and no
user menu on any board. First run is three screens and you are in.

**Services are added by hand, one at a time**, which is why the add form stays open on
*Save and add another*. Importing a board from another dashboard would fill all 23 in one step — it was
considered and not taken.

**A service has a type.** Generic is a launcher and a dot. Choosing a real type (Jellyfin,
Pi-hole, TrueNAS, …) makes the form ask for that app's own connection details, and that
is what upgrades its tile. A service is data, never code: adding one of an existing type
should never require writing any.

**Connecting a service happens where it is added, not in Settings.** A separate Settings →
Connections board was drawn and then removed. The add window is the one place a service's
type and credentials are entered, from first run and from Board layout alike. The only
connection Settings keeps is Uptime Kuma, because it serves every tile rather than one.
Settings' nav is Off-site, Board layout, Uptime Kuma, Categories, Appearance, Backup.

**Board layout moves tiles; it does not size them.** There is no tile palette
and no size switch. *Add a service* there opens the same window as first run, and
dragging a tile only changes where it sits.

## Which apps next: integrations by build order

Dozzle, HDHomeRun, Homebridge, Jellyfin, Pi-hole, Portainer, ratgdo (the garage door), TrueNAS, Uptime Kuma and UniFi are built. The tiers say which apps are worth a live tile, how each is reached and what to build
first. The **Probe** column is **illustrative**: it shows the kinds of answer a probe
gets (a version, a key wanted, a refusal, no reply) against the demo board's made-up
addresses, and is not a result from any real network. Probe your own services before
building a module for one.

### Tier 1 — build first

| Service | Auth | Probe (illustrative) |
|---|---|---|
| TrueNAS `192.0.2.10` | API key | wants a key |
| Portainer `:9443` | API token | answers — v2.x |
| Jellyfin `:8096` | API key | answers — v10.x |
| Home Assistant `192.0.2.20:8123` | long-lived token | **no reply** |
| Immich `:2283` | API key | answers |
| Paperless-ngx `:8000` | API token | answers |
| Pi-hole `192.0.2.53` | app password | **no reply** |
| AdGuard Home `192.0.2.54:3000` | login | **not running** |
| Tailscale | OAuth client | off-site |
| Garage door `192.0.2.40` | none | answers — door state |
| Audiobookshelf `:13378` | API token | answers |

### Tier 2 — worth it, more work

Uptime Kuma `192.0.2.10:3001` (built as an ordinary tile, from `/metrics` with a key; it lights
no dots, unlike in the plan above) · UniFi `192.0.2.1` (built, with an API key rather than a
local login) · Zigbee2MQTT `192.0.2.21:8080` (no REST API — MQTT topics or its
WebSocket) · Syncthing `:8384` (API key) · Vaultwarden (admin token; little to show).

### Tier 3 — link and a dot only

**Scrypted** was tried on 2026-12-28, for a tile saying whether the cameras are online, and stays a link and
a dot. It has no REST endpoint for device state; that goes through its own RPC over engine.io. Its client,
`@scrypted/client`, does read it: a user without admin rights, given only each camera's Online interface,
saw every camera and whether it was online, and the client accepts a self-signed certificate. It was turned
down for what it costs:

- *It is heavy*: 26 MB installed, 19 MB of it the OpenAI SDK, which `@scrypted/types` brings in. It would
  have to ship in the image, as the build leaves packages out of the bundle.
- *It logs its login token* to the console on every connect, which would land in the container's logs.
  Stopping it means silencing the whole server's console while each connect runs.
- *It doesn't reconnect by itself*, so a module would have to, around a full RPC client.

Writing our own copy of the RPC was ruled out too. A slim client, or a REST endpoint for device state,
would change the answer.

Gitea (status + version), Node-RED (flows, little worth a tile), Grafana (a dashboard
already), FreshRSS (an unread count at best), Speedtest Tracker, IT Tools, and a
home-made app like Recipe Box (expose what you like).

### Loose ends a probe turns up (illustrative)

- A service that refuses the connection (AdGuard Home above): not running, or its port
  moved.
- Two that time out while their neighbours answer (Pi-hole and Home Assistant above):
  more likely a VLAN or firewall boundary than an outage — worth confirming before the
  board calls them down.

## Colours before v1.2

On 2026-12-18 the palette moved to the Dracula spec's own values. What changed:

| Text on background | Was | Now |
|---|---|---|
| Primary text on the primary tint (Add service, Test connection, Save and add another) | `#E2D5FB` 9.9:1 | `#D6ACFF` 7.3:1 |
| Primary text on Selection (the highlighted menu item, the active logo) | `#E2D5FB` on `#2F2A45` 9.9:1 | `#D6ACFF` on `#44475A` 4.9:1 |
| Bad text on its tint ("no reply", Remove, a refused restore) | `#FF8B8B` 6.4:1 | `#FF6E6E` 5.3:1 |
| Bad text on a card (a field's error), on the page | `#FF8B8B` | `#FF6E6E` 5.2:1, 5.8:1 |
| A connection test that passed | `#8AF5A8` 8.5:1 | `#69FF94` 8.9:1 |
| Warning title | `#FFCF9E` 9.2:1 | `#FFB86C` 7.7:1 |
| Warning body | `#F0D9BF` 9.6:1 | `#F8F8F2` 12.4:1 |
| A refused restore's body | `#F2C4C4` 9.3:1 | `#F8F8F2` 13.6:1 |
| Text, secondary text on a floating surface | on `#282A36` 13.4:1, 8.9:1 | on `#343746` 11.1:1, 7.3:1 |
| Help text and headings in the settings menu | `#8B95C9` on `#282A36` 4.9:1 | `#C6CBE3` on `#343746` 7.3:1 |
| The grey monogram | `#C6CBE3` on `#2C2E3E` | on `#343746` 7.3:1 |
| "stopped", "external" (new) | | `#C6CBE3` on `#343746` 7.3:1; `#8BE9FD` on `#1E3B44` 8.6:1 |
| A stopped tile's name (new) | | `#8B95C9` on `#21222C` 5.4:1 |
