# HomeLabHome — design notes

What HomeLabHome does, why it does it that way, and what was tried and dropped. When a
decision changes, change it here in the same pull request.

## v1 — a logo, a link and a dot

v1 is the whole product for now: a launcher for the homelab and nothing more. It ships as
one Docker container. Everything else in this document is **Later**, and comes back one
piece at a time, only when it is missed.

- **One tile, one size.** A tile shows the service's name, its logo and its status, and
  opens its address. That is all a click does.
- **HomeLabHome checks each address itself**, with an HTTP request once a minute. Any
  reply counts as up. Until a service's first check comes back it shows a faint grey
  dot, so "not checked yet" never looks like "never checked". Uptime Kuma is not needed; it can come back later as an
  optional, better source.
- **A service is one of three kinds, and only one is checked.** *Tracked* is the
  default: checked once a minute, a green dot or "no reply". *Stopped* is on the
  network but off on purpose; it is never requested (live data included), and the tile
  says "stopped" on a grey pill, its logo greyed and its name in muted text, so it
  reads as off rather than broken, and never as up. *External* lives off the network (a
  cloud admin page, a website, Tailscale's admin page); it is never requested, and the
  tile says "external" on a cyan pill rather than showing nothing. Both pills sit where
  "no reply" does and are quieter than it: neither is a problem. This replaces v1's
  on/off check, whose "off" showed no dot at all. In `services.yaml` a tracked service
  needs nothing; the others are `kind: shut-down` (shown as stopped) or `kind: external`, written beside
  `check: false` so an older HomeLabHome still leaves them unchecked. A file or backup
  from before kinds, with only `check: false`, reads as external, which is what the old
  checkbox told you to turn it off for.
- **A service can have a secondary address** (2026-12-22): another way to reach the same
  app, such as its IP and port beside a name that goes through a reverse proxy. Both are
  checked, and there is one rule: **the tile is up if either works, and it opens the first
  one that does.** While only the secondary works, the green dot sits in a grey "2nd
  address" pill, which explains why a click lands somewhere different. The two can be typed
  in either order. It is `direct:` in `services.yaml`, the name it had first, so existing
  boards and backups work unchanged.
  - *One exception.* A 502, 503 or 504 from the main address doesn't count as working when
    there is a secondary: that is a proxy that can't reach the app. The tile opens the
    secondary if it works, and says no reply if it doesn't. When both addresses give one, it
    is the app's own answer, so it counts, as it does with no secondary set.
  - *What it replaces.* On 2026-12-21 this was the "direct address", the app's own IP and
    port, and it alone decided up or "no reply". Nobody would guess that from a form.
  - *What it costs.* An app that is down behind a proxy that still answers with a login page
    or a 404 shows as up. A rule people can predict is worth that.
  - *Said on each tile, not once.* An amber line under the bar used to say the proxy or DNS
    looked down when several names failed at once. It was a guess, and is gone: a failed
    proxy now shows as many "2nd address" pills.
  - *What reads the app itself goes to the IP.* Live data and app detection use whichever
    address is an IP, then the secondary, as a name may lead only to the proxy.
- **Tiles can write their addresses out**, off by default: none, the main one, the second or both,
  for the whole board, under Appearance in the gear's menu (`addresses:`, whose saved values are
  still `none`, `name`, `direct` and `both`). A service with only an IP writes it for Second
  too. Each is a link of its
  own, so either way in is one click. The logo shrinks to make room, and the name is one
  line. A phone's tiles are too small for it, so they never do, and its menu leaves it out.
  A live tile writes them side by side on a line of their own, under its name and summary.
- **Up is a quiet green dot. Anything else says so in words** ("no reply"), with a red
  ring on the tile. This loosens the "status is never colour alone" rule for the one
  state you see 20 times over, and keeps it for the state that matters.
- **Logos are found for you, never uploaded by hand.** In order: the dashboard-icons
  set, matched on the service's name (`jellyfin`, `pi-hole`, …); then the app's own
  icon, read from its address (the page's `apple-touch-icon` or `icon` link, then
  `/apple-touch-icon.png`, then `/favicon.ico`); then a
  tinted monogram. When the match is wrong, the Logo field is also a searchable list of
  every dashboard-icons name, each with its thumbnail: type part of a name, or open the
  list. Light and dark variants aren't listed separately, since HomeLabHome picks the one
  that reads on a dark tile. A name that isn't in the list still works, and falls through
  to the app's own icon. Uploading an image stays as an override. Where an icon comes in
  light and dark variants, take the one that reads on a dark tile: Portainer's white P,
  not its black one. On the demo board, 21 of the 23 come from dashboard-icons. Garage door and
  Recipe Box have none in the set and no address that answers, so they show the
  monogram, the way the fallback would.
- **Sections are cards**, laid out in columns: Network and Home Automation
  side by side over Hosting / NAS, with Tools beside them. They are data: a service
  picks its section, and a new section name makes a new card.
- **Add and edit are one small form**: name, address, secondary address, logo, section, and what it is
  (tracked, stopped or external). Edit board turns each tile into a handle you drag to reorder and
  click to edit. There is no settings page and no first-run wizard; an empty board
  shows Add service.
- **The board fits the window when it can** (2026-12-21). Both views draw tiles as large as
  the window allows without scrolling, from 150px down to 104px, and a column takes more
  or fewer tiles across when that lets them be larger. So a section's `columns:` is the
  width it would like, not a fixed one. A window too small even for 104px tiles scrolls,
  with tiles back at 150px. Addresses stay whole: a long one is drawn a little smaller, and
  a host's address and detail take a line each where one is too short. Phones are unchanged: one column, which scrolls.
- **Sections move by their header, into the column you put them in.** Until a card
  is dragged, the board works its columns out from the sections' order, as above. In
  edit mode a card's header is its handle. Drop it on another card's top or bottom half
  and it joins that card's column, above or below it. Drop it in a gap between columns,
  or on *New column* at the right end, and it starts a column of its own; a column left
  empty goes. A bar shows where it will land, and the board keeps still until the drop.
  From the first drag every section keeps its column (`lane:` in `services.yaml`), and
  each column is a plain stack, one card under another and all as wide as the column, so four cards can become two
  columns instead of a row across the top. A section added later joins the last column.
  *New column* stays inside the margin beside the board, as a strip where that is thin, so
  picking up a card never widens the page.
  If the columns are too wide for the window even with small tiles, the board works them out again for that
  window, and taking `lane:` off every section by hand goes back to worked-out columns.
  Dragging is the only way to move a card: header buttons to step one place were tried
  and dropped (2026-12-18), as was keeping only the order with the columns always
  worked out, which left wide screens with every card in a row along the top.
- **Moves are saved by Done and put back by Undo moves** (2026-12-22). Dragging tiles and
  sections changes only the page until Done writes it, and closing the page with moves
  unsaved asks first. Undo moves leaves you in edit mode, and is off until something has
  moved. It was called Cancel, which read as undoing everything, while what a window's own
  Save wrote (a new or changed service, the board's name, its hosts) stays. Moves not saved
  yet survive those saves, and still wait for Done.
- **A window floats over the board, which stays in sight, dimmed.** The add/edit form
  and the restore window are centred over it; the page behind does not scroll, and a
  window taller than the screen scrolls inside itself between its heading and its
  buttons. Clicking the dimmed board does nothing, so a stray click never throws away
  what was typed: Close, Cancel and Escape are the ways out. (An opaque backdrop hid the
  board you were adding to, and was dropped in v1.1.)
- **The top bar holds the name, the search field, Edit board, the view switch and the gear**
  (2026-12-22). One click on Edit board enters edit mode, with no dropdown in between, which
  would add a click to every edit. On 2026-12-21 it was in the gear's menu with Add service,
  to keep the bar to what is used every day; that hid the way to change the board behind a
  gear that otherwise holds settings. The search field is in the middle of the window,
  whatever stands at either end, until a small window needs that room. An empty board keeps
  its large Add service button.
- **Everything that changes the board is in edit mode** (2026-12-22). There the
  whole bar is tinted purple, so it reads as a mode, and is grouped. On the left is what
  changes the board: the name with a pen (click it to rename the board), Add service and
  Manage hosts. At the far right, past a short hint and the view switch, is the way out:
  Undo moves and Done. A second bar would push the board down just as a drag starts, and one
  floating at the bottom would cover tiles, so the top bar changes instead. It says *Manage* hosts so as not to be a second button
  called Hosts beside the switch. The search and the gear are gone while editing: that makes
  the room, and keeps Restore away from moves not saved yet. Adding a service takes two clicks, as it
  did from the menu, and leaves you in edit mode until Done. Under 1100px Edit board,
  Manage hosts and Undo moves are icons, their words kept for screen readers and in the
  tooltip; under 800px so is Add service, and the hint goes under 1200px.
- **Settings live behind the gear: Appearance and Backup.** It opens a small menu, not a
  page, so "no settings page" still holds for v1. Appearance has the theme, saved in the
  browser, and Addresses on tiles, which only changes how tiles look but does so for
  everyone; a line under each says which. Every row has an icon, so their words line up.
  Later settings join the menu as sections of their own, or the gear opens a Settings page
  of its own. A ⋯ was tried first and dropped, because it didn't say where restore was.
- **Where there is no edit mode, the gear keeps what it holds.** On a phone, and on an empty
  board, the menu starts with Add service, on its own, then Board: *Rename board…* and
  *Hosts…*.
- **Light mode is a choice in the menu** (2026-12-21). Appearance › Theme is Dark or Light;
  dark is the default. It belongs to the browser, like the Categories and Hosts switch, not
  to `services.yaml`: a wall screen and a laptop can differ. The menu stays open on a choice,
  so the board can be seen changing. Logos are still picked to read on a dark tile, so in light
  mode one that would vanish (most of its visible pixels near white or pale grey, under 1.5:1 on the tile, such as
  Portainer's white P) keeps a dark plate under it. The page works that out itself
  (`logoPlate.ts`), so it covers app icons and uploads too, which have no second variant.
- **The board's name changes in edit mode**, by clicking it; on a phone or an empty board,
  from the gear's *Rename board…*. Either opens a small
  window with one field, filled with the name now and selected, so typing replaces it.
  Save writes the `name:` line in `services.yaml`, and the top bar and the browser tab
  follow; Cancel, Close and Escape leave it as it was. A blank name is refused in words
  under the field, with Save off until there is one; spaces at either end are dropped
  and runs of them closed up, and the window takes at most 60 characters. A hand edit
  of `name:` keeps working, and the window does not limit what was written by hand.
- **The board comes out and goes back as one file.** The Backup section has
  *Download backup* and *Restore from backup…*. A backup is JSON
  (`homelabhome-backup-YYYY-MM-DD.json`): the board's name, its sections, services and hosts,
  integration keys included, since it is a full backup and is to be kept like one,
  and the uploaded logos inside it. Logos from dashboard-icons and the apps are left out;
  they are found again. Restoring reads the file first and shows what it holds
  against the board now, and anything it will leave out, in words; nothing changes
  until *Replace board*. A file that is not a backup is refused with the board
  untouched. Before replacing, the current `services.yaml` is copied to
  `/data/backups/`, keeping the last 10. It replaces the board; it never merges.
- **On a phone the board is one column.** Under about 700px wide, every section is a
  full-width card and tiles go three across, sized from the screen's width (about 109px
  on a 390px phone) instead of the wide board's 150px: the same tile, with a smaller
  logo and names cut at two lines. The sections come in the wide board's order, its
  columns read one after another, and the phone never writes `lane:`, so the columns
  dragged on a wide screen survive. The top bar keeps the mark, the name (cut short if
  it must be) and the gear, with Add service, Rename and Hosts in its menu; the view switch is the first
  row of the page. There is no Edit board on a phone, since arranging is by dragging and that
  is done on a wider screen. The add/edit window
  becomes a sheet that fills the screen: the tile preview above the fields, the fields
  stacked, and the buttons pinned to the bottom. Touch targets are at least 44px, fields
  use 16px text so the phone does not zoom in, nothing sticks in its hover look after a
  tap, and the bars keep clear of the notch and the home indicator. A tablet (768px and
  up) keeps the wide board, with tighter padding.
- **Services are data, kept in one file** on the container's volume. The form writes
  that file and hand-editing it works too.
- **Live data grows one integration at a time, and the app says which it is** (2026-12-21).
  Nobody picks a type, and the service's name decides nothing: HomeLabHome reads the home
  page at the address (of two, the IP, then the secondary), which narrows the list, and the
  likely apps are asked something only they would answer. No key is sent. The form asks as
  the address is typed, and the server keeps asking a tracked service once a minute until
  something answers. The answer is remembered (`apps.json` on the volume), so an outage or a
  login page doesn't lose it; only another app identifying itself replaces it.
  - *Recognised:* a Live data section with that integration's own fields, a Test connection
    button and its result. Leaving the key empty keeps a plain tile. Disconnect is a button.
  - *Not recognised:* one line saying so, with "Connect it anyway" for an app that hides who
    it is until you log in. It is the only place an app is picked by hand.
  - *Either way* a new or changed connection is saved only once the app has accepted the key
    and said it is that app, so a tile can't be connected as the wrong one. An app that is
    down stops a new connection, not an edit to one that already worked.

  Before this the section appeared when the name matched, so a Jellyfin called "Media
  Server" could never be connected; then it was a list on every service, which offered
  Jellyfin for apps that aren't.

The first-run wizard, connecting Uptime Kuma, notifications, off-site services
and most live tiles are **Later**. Where a decision about them below conflicts with v1,
v1 wins for now.

## Hosts — the same board, by machine

Designed and built 2026-12-21. Sections answer "what is it for"; this answers "what does
it run on", which is the question when a machine is down.

- **A switch, not a second board.** Categories | Hosts flips the one set of tiles between
  the two groupings, live tiles and written-out addresses included. The choice is kept by
  each browser, and starts at Categories.
- **The switch says what it does** (2026-12-22). It starts with "Group by", inside the same pill, as the two
  words alone could be pages or filters, and each half has a tooltip. The words show from
  1360px and not in edit mode, where the bar needs the room; the tooltips are always there.
- **A host can sit inside another**, drawn as a box in a box: NAS, then TrueNAS apps, then
  Portainer. A machine shows its own services in a column on the left and its boxes on the
  right; when there isn't room, and on a phone, the boxes go under them.
- **Services find their host by address, and never by DNS.** In order: the service's own
  `host:`, if that host exists; *Off network* for an external service; the host whose
  address is in either `url` or `direct`, an IP before a name and then `direct` first; *Unplaced*. Names behind a
  reverse proxy are not looked up, since they all lead to the proxy. A box has no address
  of its own, so what runs in it is ticked in the Hosts window or picked under Runs on.
- **Only hosts with something on them are drawn.** The same goes for Off network and
  Unplaced. A machine whose boxes hold services stays, even with none of its own.
- **The columns are worked out from the window.** Cards keep the hosts' order down each column, no column is squeezed below the width its
  widest card wants (that turned small hosts into towers one tile wide), and of what is
  left the shortest board wins. There is no `lane:` for hosts: their order is the control.
- **Tiles are dragged only in Categories.** In Hosts, edit mode opens forms: a tile's, or a
  host's from its pen. Dragging a tile to another host would look like moving the app.
- **Hosts are reordered in their window**, by dragging the grip or with the arrow keys on
  it, among the hosts beside them; a host's boxes go with it. *Inside* in its form is what
  moves it into another.
- **An untick that can't stick says so.** Unticking a service puts it back on Automatic. If
  its address would return it to the same host, the row says "Its address puts it back
  here" instead of the tick seeming to fail.
- **Renaming a host carries the services and boxes that name it. Removing one** puts its
  services back on Automatic and moves its boxes up a level.
- **A hand edit can't break the board.** An unknown `host:` or `in:` is ignored but kept in
  the file, a repeated name counts once, and a loop of `in:` is cut at the first host in
  the list.
- **Runs on is hidden until there is a host**, so a board without them keeps v1's form. The
  Hosts view then says "No hosts yet" and offers to add one.
- **Left out on purpose:** lines between hosts, network discovery, services without an
  address, and dragging between hosts.

## Search — the board, filtered

Built 2026-12-21, as decided under Later: it filters the board in place.

- **Every word typed must be somewhere in what the board knows of a service**: its name,
  its section, its address and secondary address, or the host it runs on (name, address and
  detail) and whatever that host is inside. So an IP, a port, a machine or a name all
  work, and `nas media` narrows one by the other. Schemes are not searched, since "http"
  would match everything. What matched is marked where the board shows it.
- **What is left keeps its size and its place.** The columns are still planned from the
  whole board, so nothing jumps as you type. A section, host or box with nothing left
  goes. The same query holds in both views.
- **`/` goes to the field, Escape clears it.** Nothing is remembered between visits.
- **Not in edit mode.** Saving a drag made on part of the board would save that part as
  the whole.
- **On a phone** the field is under the view switch and scrolls away with it.

## The integration contract

An integration is one self-contained module. Adding one means adding a module: the
form, the board and the stored services never change. Jellyfin was the first
(2026-12-20); `docs/integrations.md` is the how-to for the next.

Each module declares four things:

| Part | What it declares | Jellyfin, for example |
|---|---|---|
| **Identity** | `id`, display name, logo name, and how to recognise the app without a key: by its home page, by something only it answers, or both | `jellyfin`; the page mentions Jellyfin and `/System/Info/Public` says "Jellyfin Server" |
| **Fields** | What it needs beyond the address: each with an id, label, kind (`text`, `secret`, `url`, `number`), whether it is required, and a hint saying where to find it | `apiKey`, secret, required, "In Jellyfin: Dashboard › API Keys, then +" |
| **Tile** | Its one size (`small` 2×1 or `large` 2×2, see *Tiles* below), how it draws the data it fetched, and, when it cuts a list, what the expand panel shows | small; two streams with a bar each, the rest in the panel |
| **Fetch** | How to get the data from the address and fields, how often (slow parts less often), and how to test a connection (returning the app's version on success) | `/Sessions` and `/ScheduledTasks` every 10 s, counts every 5 min, recently played every 2; test reads `/System/Info` |

Rules that hold for every module:

- **The address is shared.** A module never asks for the address again; it reads the
  one the tile opens or, of two, the one likelier to be the app itself (the IP, then the secondary). A field may override it only where the API lives elsewhere.
- **Secrets stay on the server.** A `secret` field is written once, never sent back to
  the browser, and shown as *Saved*. The browser never calls a service's API; the
  container does, and hands the browser only what the tile draws.
- **Live data never decides the dot.** *Is it up* stays the address check. A failed
  fetch shows on the tile in words ("can't read Jellyfin: key refused") while the dot
  can still be green.
- **A tile without its data falls back to its plain self**, never to an empty box.
- **Images go through the server** too (`/api/live/<service>/image/<ref>`), so a poster
  never needs the browser to reach the service or know its key.
- **The auth kinds in the tiers below** are what the field kinds must cover: an API
  key (as a query value or an `X-Api-Key` header), a bearer token, an app password,
  none at all (a garage-door controller), a login that returns a session or a JWT
  (AdGuard Home, UniFi), and an OAuth client (Tailscale). Zigbee2MQTT, with no REST
  API, is the case that may need a module to own a connection (MQTT) rather than poll.
- **A session is kept, and handed back** (2026-12-22, with Pi-hole). An app that signs in
  rather than taking a key has few sessions to give (Pi-hole: 16, shared with everyone on
  its pages). A module keeps one between runs, signs in again once when the app ends it,
  waits five minutes after a refused password, and signs out in `close` when its service
  is removed, stopped or changed and when the server stops. Runs of one service never
  overlap, so two can't sign in at once.

## Later: decisions already made

These were worked out in the fuller design from before v1, which had a sidebar of
categories and a rail for notifications and off-site services. None of it is built.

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

## Theme — Dracula

The palette is the [Dracula spec](https://draculatheme.com/spec), Classic. Where the
spec has a value for a role it is used; the rows marked *not in the spec* say why not.
Moved to spec values in v1.2 (2026-12-18).

| Role | Hex | From the spec |
|---|---|---|
| Page background | `#21222C` | Background Dark |
| Card | `#282A36` | Background |
| Sidebar / top bar | `#191A21` | Background Darker |
| Border | `#424450` | Background Lighter |
| Divider | `#343746` | Background Light |
| Raised, and floating surfaces (the settings menu, the logo list) | `#343746` | Background Light / floating elements |
| Hover or active item on a floating surface | `#44475A` | Selection |
| Hovered border | `#6272A4` | Comment |
| Text | `#F8F8F2` | Foreground; hover `#FFFFFF`, Bright White |
| Secondary text | `#C6CBE3` | *not in the spec*: it has nothing between Foreground and Comment, and headings and labels need a step down from Foreground that still reads at 12–13px |
| Muted text | `#8B95C9` | *not in the spec*: Comment `#6272A4` is ~3:1 on `#282A36` and the spec asks for 4.5:1. Muted text never sits on a floating surface (4.1:1 there); it uses secondary text instead |
| Faint (≥18px only) | `#6272A4` | Comment |
| Primary / interactive | `#BD93F9` | Purple |
| Light text on a tint | `#D6ACFF` purple, `#FF6E6E` red, `#69FF94` green | Bright Blue, Bright Red, Bright Green (ANSI) |
| Warning title, on its tint | `#FFB86C` | Orange: the ANSI set has no orange, and Bright Yellow `#FFFFA5` would turn a warning yellow |
| Callout body text | `#F8F8F2` | Foreground |
| Interactive border (edit mode's dashed tiles, a dragged card, a drop target) | `#815CD6` | Functional Purple: the spec gives interactive borders the functional colours |
| The checking dot | `#6272A4` | Comment |
| Good / Warning / Bad / Info | `#50FA7B` / `#FFB86C` / `#FF5555` / `#8BE9FD` | Green / Orange / Red / Cyan. The bright accents stay for UI rather than the spec's functional colours (`#089108`, `#A39514`, `#DE5735`, `#0081D6`), which are darker and duller on these backgrounds; only Functional Purple is used, for borders |
| Accents 2 and 3 | `#FF79C6`, `#F1FA8C` | Pink, Yellow |
| Tints: primary `#2F2A45` (monogram `#352C4D`), good `#24402C`, warning `#3B2E1E`, bad `#3D2129`, info `#1E3B44`, pink `#3E2438`, yellow `#3A3A22` | | *not in the spec*: it has no tinted surfaces. Each is its accent mixed into the background, dark enough for its light text to pass |
| A down tile's ring | `#6B2F38`, hover `#8A3A46` | *not in the spec*: Red mixed into the background. Red itself, or Functional Red, would outshout the words "no reply", which are what carry the state |
| A stopped tile's pill; its name | `#C6CBE3` on `#343746`; `#8B95C9` | Secondary text on Background Light, the neutral surface; muted text for the name, with the logo greyscale at 45%. Neutral, so it reads as off rather than as a problem |
| An external tile's pill | `#8BE9FD` on `#1E3B44` | Info on the info tint: a fact about the service, not a state to act on |
| A box inside a host, and a box inside that | `#2F313F`, border `#4B4E60`; `#373A4A`, border `#5A5E74` | *not in the spec*: two steps between Background and Selection, so each level reads as raised from the one around it |
| Muted text in a box | `#A0A9D6` | *not in the spec*: Muted text, lightened to stay readable on the boxes (5.6:1 and 4.9:1) |
| The live-data section's border | `#4A3F6B` | *not in the spec*: Purple mixed into Background Dark, so the section belongs to the primary colour without the weight of an interactive border |

Every text and background pair is at least 4.5:1. The pairs v1.2 changed:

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

Non-text marks, against 3:1: the edit border `#815CD6` is 3.3:1 on a tile and 3.0:1
on a card; the checking dot `#6272A4` is 3.4:1 (it was 2.5:1). Borders and dividers are
decoration, under 3:1 on purpose. Status is never colour alone: every state carries a
word ("stopped", "restarting", "no reply", "external").

### Light — Alucard

Light mode is Alucard Classic, Dracula's own light theme, from the same spec. Each role above
has a light value under the same variable name in `styles.css`; nothing else changes.

| Role | Hex | From the spec |
|---|---|---|
| Page background, tiles | `#FFFBEB` | Background |
| Card | `#F6F2E3` | *not in the spec*: between Background and Floating, so a tile and a menu each stand apart from it |
| Top bar | `#ECE9DF` | Background Lighter |
| Border | `#CECCC0` | Background Dark |
| Divider; hover or active item | `#DEDCCF` | Background Light |
| Floating surfaces, neutral pills | `#EFEDDC` | Floating elements |
| Text; muted text | `#1F1F1F`; `#6C664B` | Foreground; Comment, which passes here |
| Secondary text; muted text in a box | `#4A4633`; `#5A5540` | *not in the spec*: steps between the two |
| Primary / Good / Warning / Bad / Info | `#644AC9` / `#14710A` / `#A34D14` / `#CB3A2A` / `#036A96` | Purple / Green / Orange / Red / Cyan |
| Pink | `#A3144D` | Pink |
| Yellow, primary and bad text on a tint | `#75610F`, `#5A41BA`, `#B23022` | *not in the spec*: Yellow, Purple and Red, darkened to pass on their tints |
| Interactive border | `#815CD6` | Functional Purple, as in dark |
| Hovered border, the checking dot | `#8A8468` | *not in the spec*: Comment, lightened |
| Tints: primary `#E6DFF3`, good `#DCEBCF`, warning `#F8E5CB`, bad `#F9DFD6`, info `#D8E9EA`, pink `#F6DCDD`, yellow `#EFE6BE` | | *not in the spec*: each accent mixed into the background |

Every text pair is at least 4.5:1 here too; the closest are warning on its tint (4.7:1) and
muted text on the top bar (4.75:1). The checking dot is 3.6:1 on a tile.

Type: **Space Grotesk** 500/600/700 for headings and numbers, **IBM Plex Sans** 400/500/600
for body, **JetBrains Mono** 400/500 for hosts, ports and endpoints.

Radii: cards 18px, tiles 13px, buttons/chips 9–11px, pills 20px.

## Tiles — one tile, one size

The earliest catalogue keyed a shape to each
*kind of data* (big state, proportion, two-way flow, …). The next offered every
integration in two sizes for the user to pick from. Both were replaced: a service is
**generic or enriched**, and an enriched tile comes in **exactly one size, whichever its
data fills**. Nobody picks a size, so there is nothing to resize on the board.

**The expand panel** (2026-12-20, with Jellyfin) is how a tile shows more without
growing. When a tile cuts its list, its header's count becomes a button ("+3 more"); it
opens the full view in a panel grown from the tile's corner, over the board, so
nothing on the board moves (a sheet from the bottom on a phone). It is a quick look, not a
step to finish, so the board is dimmed only behind the phone's sheet (2026-12-21). Escape, a click outside
or its close button put it away. Growing the tile itself was turned down: with data
every 10 s, the board would reflow under the pointer. The panel is one shared component;
an integration only supplies what goes in it. Because of it, prefer **small**: Jellyfin
was drawn large and is built small, its posters and devices moved to the panel.

**One rule for clicks** (2026-12-21): the tile opens the app, and anything that does something
else looks like a button or a link and lights up by itself. Posters on the tile are part of
the tile; the panel has one look for its button wherever it sits.

Two principles hold either way: **draw the thing, not a bar about the thing**, and
**when a list is too long, show the exceptions and count the rest**.

| Kind | Size | Examples |
|---|---|---|
| Generic | 1×1 | Its address, its Kuma dot and a launch button — what every service is until a type is picked |
| Enriched, small | 2×1 | Pi-hole (built): blocking on or off, the share blocked with a bar, and the queries. Jellyfin (built): two streams with a bar each, transcodes first in orange; the counts beside the posters of what was last played when nothing plays, with a Recent button. A library scan is a few words in the header ("scanning 66%"), its bar in the panel: it is routine, and takes minutes. Portainer (built): the containers in trouble, each with its reason, then the latest changes in the rows left over. Immich: a block per phone, and which one is still uploading |
| Enriched, large | 2×2 | TrueNAS (all three meters and uptime), Uptime Kuma (the strip, with the failures named) |

**Pi-hole** (2026-12-22) is small. The question is *is it blocking, and is it doing
anything*: the header says "blocking on", and the body gives the share blocked with a bar,
the queries and the number blocked. Off is orange, and in words: "Not blocking", then "back
on in 4m" or "until turned back on"; the dot stays green, since the address answers. The
counts say *24 h*, not *today*: Pi-hole's quick summary is its last 24 hours, and a count
since midnight would search its database on every run. Its button opens the top five blocked
domains and top five clients, asked for every two minutes. Nothing on it turns blocking on
or off. A short or phone tile drops the bar, and a count that doesn't fit whole.

**Portainer** (2026-12-22) is small. The question is *is anything broken, and why; and did
anything change while I wasn't looking*. It has three rows (two on a phone or a low tile):
problems first, then the latest changes in whatever is left, so it is never blank. It was
drawn large twice: with the containers' states it was half empty, and filling it took old news.

- *A problem has its reason*: "restarted 14 times", "out of memory", "failing health check",
  "exited, code 1". Docker's list gives only a state, so the few in trouble are asked about
  one by one. A container that crashes in a loop reads "running" between crashes, so one that
  has just started is asked about too.
- *Stopped on purpose is only counted*: exit code 0, and 143, which many apps give on an
  ordinary `docker stop`. 137 is a problem, since it can mean the memory ran out.
- *A change* is a container that was created, started or stopped, whatever its age. A stack
  that changed together is one row. It says "created", not "updated": Docker can't tell.
- *An environment that doesn't answer* takes the first row, and the others still show.
- *The panel* has the problems, five changes, then every container by stack with how long it
  has been up. Stacks of one are gathered at the end. It says how many containers the token
  can't see, because Portainer leaves them out without a word.
- *Hidden containers* replace "all well" in the header ("12 hidden"), since the tile can't
  vouch for them. When the token sees none at all, that is orange and the tile says what to do.
- *Left out:* processor and memory (a request per container every time), ports and images. A
  count of image updates is a possible next step.
- The page gets names, stacks, states and ages, never labels or environment variables, and
  every request is a GET. Portainer's community edition has no read-only token: one can do
  whatever its user can.

An integration earns the large size the same way it earns an enriched tile at all: only
if the extra room answers a question you'd otherwise open the app for. With one answer,
a larger tile would be padding.

Grid: 6 columns, 88px rows, 12px gap. Enriched tiles span 2 columns, at 2×1 or 2×2.
Generic tiles are 1×1. Use `grid-auto-flow: dense`, or the packing
goes ragged the moment a service is added. Selecting a category does not
change the grid or the tile sizes.

## Integrations, by build order

The tiers say which apps are worth a live tile, how each is reached and what to build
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

Uptime Kuma `192.0.2.10:3001` (no REST API — `/metrics` Prometheus with a key, or a
socket.io client; **do this one first**, it lights every dot) · UniFi `192.0.2.1`
(local login) · Zigbee2MQTT `192.0.2.21:8080` (no REST API — MQTT topics or its
WebSocket) · Syncthing `:8384` (API key) · Vaultwarden (admin token; little to show).

### Tier 3 — link and a dot only

Gitea (status + version), Node-RED (flows, little worth a tile), Grafana (a dashboard
already), FreshRSS (an unread count at best), Speedtest Tracker, IT Tools, and a
home-made app like Recipe Box (expose what you like).

### Loose ends a probe turns up (illustrative)

- A service that refuses the connection (AdGuard Home above): not running, or its port
  moved.
- Two that time out while their neighbours answer (Pi-hole and Home Assistant above):
  more likely a VLAN or firewall boundary than an outage — worth confirming before the
  board calls them down.

## The demo board

HomeLabHome's demo board is made up: 23 common self-hosted apps in four sections, which
`src/server/seed.ts` writes to an empty volume. Its addresses are documentation addresses
(192.0.2.0/24, RFC 5737) and `example.lan` names, so none of them belongs to a real
network. The same goes for every example here.
