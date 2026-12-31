# HomeLabHome — design notes

What HomeLabHome does now, and why it does it that way. When a decision changes, change it
here in the same pull request, and move what it replaces to [`history.md`](history.md), which
also holds the plans that were never built. What each live tile shows and needs, in short, is in
[`live-tiles.md`](live-tiles.md).

## The board — a logo, a link and a dot

A tile for every service, live data on the few that earn it, in one Docker container.

- **For trusted home networks only** (2026-12-22). There is no password, no sign-in and no
  accounts, and none are planned: whoever can reach the port can change the board and download
  its keys. A sign-in good enough to face the internet is a product of its own, and a weak one
  would invite people to try. The README says so before anything else about security. What the
  server does guard against is the one thing a trusted network doesn't stop, a web page from
  outside using the browser of someone on it:
  - *Requests from another site are refused*, reads included: by `Sec-Fetch-Site`, or without
    that header by an `Origin` whose host isn't the `Host` asked for. Browsers leave
    `Sec-Fetch-Site` out on a plain-HTTP LAN address, so the second is the one that usually
    decides. A request with neither (curl, a script) is let through. Whatever takes JSON takes
    only `application/json`, which another site can't send without asking first.
  - *A saved key goes only to an address the service already has*, in Test connection and on
    save, stopped services included. At a new one the form asks for it again.
  - *It answers only to names a website can't have* (2026-12-31): an IP, a name with no dots, a local
    ending such as `.lan`, and those in `ALLOWED_HOSTS`. A website can point its own name at the
    server (DNS rebinding), and is then the same site to a browser, so the check above lets it through
    to the backup and every key in it. A refused page says what to set. The cost is one setting for
    anyone who uses a domain of their own.
  - *A key doesn't follow a redirect to another host* (2026-12-31), only one in the same place or to
    the same machine's HTTPS. `fetch` drops `Authorization` by itself, but not an `X-API-Key`. The tile says
    which address to use instead.
  - *No other site can frame the page* (2026-12-31), where a click could land on the board unseen.
- **A plain tile shows the service's name, its logo and its status**, and opens its address.
  One with live data is wider (*Tiles* below), and still opens its app.
- **HomeLabHome checks each address itself**, with an HTTP request once a minute. Any
  reply counts as up. Until a service's first check comes back it shows a faint grey
  dot, so "not checked yet" never looks like "never checked". Uptime Kuma is not needed. The interval can be
  changed, but not to under 10 seconds, which is how long a check may wait for its reply.
  - *One that stops answering is asked again 5 seconds later* (2026-12-29), and only then says "no
    reply", so a network blip is never an outage. Coming back needs one reply.
- **The page says when it can't be trusted** (2026-12-29). Out of touch with the server, the bar says
  so and how old the statuses are, and they lose their colour: a hollow dot, a grey "no reply",
  faded live data. Tiles still open their apps. It keeps trying every 3 seconds by itself, as a browser
  gives up for good on a 502 from a proxy; and it counts a minute of silence as lost, as the
  server sends a ping every 25 seconds.
- **A service is one of three kinds, and only one is checked.** *Tracked* is the
  default: checked once a minute, a green dot or "no reply". *Stopped* is on the
  network but off on purpose; it is never requested (live data included), and the tile
  says "stopped" on a grey pill, its logo greyed and its name in muted text, so it
  reads as off rather than broken, and never as up. *External* lives off the network (a
  cloud admin page, a website, Tailscale's admin page); it is never requested, and the
  tile says "external" on a cyan pill rather than showing nothing. Both pills sit where
  "no reply" does and are quieter than it: neither is a problem. In `services.yaml` a tracked service
  needs nothing; the others are `kind: stopped` or `kind: external`, written beside
  `check: false` so an older HomeLabHome still leaves them unchecked. A file or backup
  from before kinds, with only `check: false`, reads as external, which is what the old
  checkbox told you to turn it off for.
- **A service can have a secondary address** (2026-12-22): another way to reach the same
  app, such as its IP and port beside a name that goes through a reverse proxy. Both are
  checked, and there is one rule: **the tile is up if either works, and it opens the first
  one that does.** While only the secondary works, the green dot sits in a grey "2nd
  address" pill, which explains why a click lands somewhere different. The two can be typed
  in either order. It is `secondary:` in `services.yaml`.
  - *One exception.* A 502, 503 or 504 from the main address doesn't count as working when
    there is a secondary: that is a proxy that can't reach the app. The tile opens the
    secondary if it works, and says no reply if it doesn't. When both addresses give one, it
    is the app's own answer, so it counts, as it does with no secondary set.
  - *What it costs.* An app that is down behind a proxy that still answers with a login page
    or a 404 shows as up. A rule people can predict is worth that.
  - *What reads the app itself goes to the IP.* Live data and app detection use whichever
    address is an IP, then the secondary, as a name may lead only to the proxy.
- **A service can have no page to open** (2026-12-29): a reverse proxy, an updater, a database. It is
  **No page to open** in the form and `page: false` in `services.yaml`. Its tile is in Hosts only, as Apps
  is what can be opened. It isn't a link, says "no page" under the name, and has no hover. It never
  writes its addresses out or says "2nd address", as both are about what a click opens. Its agents'
  tiles open nothing either. It doesn't depend on the kind.
  - *Its address is optional*: a web address, or a port as `tcp://host:port` for something that
    doesn't speak HTTP. With none it says "not checked", in words, so Hosts can show everything
    that runs, and nothing claims to be up that wasn't asked.
  - *What this costs*: a stopped reverse proxy has no tile in Apps. What is behind it says "no reply"
    there, or "2nd address".
- **An option that adds or changes a tile says which view it is in, first and in bold**: *No page to
  open* and *Also runs on* are both Hosts only.
- **The file says what the page says** (2026-12-22): `secondary:`, `kind: stopped`, and
  `addresses: main` or `secondary`. They were `direct:`, `shut-down`, `name` and `direct`, which
  are still read, and written as the new ones on the next save. The code keeps the older names
  inside (`store.ts` translates), to keep the change small.
- **An address by hand needs no scheme**: `192.0.2.10:8096` is read as `http://`. One that can't
  be read at all leaves its service on the board, saying "no reply", and in the file.
- **Tiles can write their addresses out**, off by default: none, the main one, the second or both,
  for the whole board, under Appearance in the gear's menu (`addresses:`,
  which is `main`, `secondary` or `both`). A service with only an IP writes it for Second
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
- **Add and edit are one small form**: name, address, secondary address, logo, section and host. What few services
  need is folded under *More options* (2026-12-31), open when one of them is in use: whether it has a
  page, the other hosts it runs on, and what it is (tracked, stopped or external). Edit board turns each tile into a handle you drag to reorder and
  click to edit, at the size it has on the board, so a live tile is as wide there as when it
  shows data. A tile dropped on another's left half lands before it, on its right half after
  it. There is no settings page and no first-run wizard; an empty board
  shows Add service, and the form there has a section, "Services", filled in, so a name and an
  address are enough.
- **Live data is offered under the addresses** (2026-12-31), as soon as the app there is recognised.
  It was the last thing in the form, below the fold, where nobody saw it.
- **What is wrong with an address is said under it** (2026-12-30), not at the end of the form,
  where it was below the fold: that nothing answers there yet, or that it is `localhost`, which to
  HomeLabHome is its own container. Neither stops a save, as an app may be off, and
  with host networking `localhost` does answer.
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
  A card moves only by dragging, or by *Optimize layout*.
- **Optimize layout arranges the board for you** (2026-12-28). A button in edit mode, in
  both views (Hosts has its own rules, below). In Apps it changes which column each card is in, how wide the columns are and the
  order of the tiles, and never which section a service is in. In order, it wants the board
  on one screen, then the fewest blank tile spaces inside the cards, then larger tiles: one
  blank space fewer is worth tiles up to 24px smaller. Cards and tiles keep the order they had
  where that costs nothing, and no column is under two tiles wide, which a section's name
  needs. It is for the window it is pressed in; another window still fits what was saved as it
  would any arrangement. It is a move like a drag: Done saves it and Undo moves puts it back. When it finds
  nothing better it says so and changes nothing. It sets `lane:` and `columns:` on every section.
- **Moves are saved by Done and put back by Undo moves** (2026-12-22). Dragging tiles and
  sections changes only the page until Done writes it, and closing the page with moves
  unsaved asks first. Undo moves leaves you in edit mode, and is off until something has
  moved. What a window's own Save wrote (a new or changed service, the board's name, its
  hosts) stays. Moves not saved
  yet survive those saves, and still wait for Done.
- **A window floats over the board, which stays in sight, dimmed.** The add/edit form
  and the restore window are centred over it; the page behind does not scroll, and a
  window taller than the screen scrolls inside itself between its heading and its
  buttons. Clicking the dimmed board does nothing, so a stray click never throws away
  what was typed: Close, Cancel and Escape are the ways out. Escape is easily pressed by
  mistake, so with something changed it asks "Discard your changes?" first, and Escape again
  keeps editing. Close and Cancel are meant, so they don't ask.
- **The top bar holds the name, the search field, Edit board, the view switch and the gear**
  (2026-12-22). One click on Edit board enters edit mode, with no dropdown in between, which
  would add a click to every edit. The search field is in the middle of the window,
  whatever stands at either end, until a small window needs that room. An empty board keeps
  its large Add service button.
- **Everything that changes the board is in edit mode** (2026-12-22). There the
  whole bar is tinted purple, so it reads as a mode, and is grouped. On the left is what
  changes the board: the name with a pen (click it to rename the board), Add service,
  Manage hosts and Optimize layout. At the far right, past a short hint and the view switch, is the way out:
  Undo moves and Done. A second bar would push the board down just as a drag starts, and one
  floating at the bottom would cover tiles, so the top bar changes instead. It says *Manage* hosts so as not to be a second button
  called Hosts beside the switch. The search and the gear are gone while editing: that makes
  the room, and keeps Restore away from moves not saved yet. Adding a service takes two clicks, as it
  did from the menu, and leaves you in edit mode until Done. Under 1240px
  Manage hosts, Optimize layout and Undo moves are icons and the hint goes, and under 1100px so is
  Edit board, their words kept for screen readers and in the tooltip; under 800px so is Add service.
- **Settings live behind the gear: Appearance and Backup.** It opens a small menu, not a
  page, so there is still no settings page. Appearance has the theme, saved in the
  browser, and Addresses on tiles, which only changes how tiles look but does so for
  everyone; a line under each says which. Every row has an icon, so their words line up.
  Later settings join the menu as sections of their own, or the gear opens a Settings page
  of its own.
- **Where there is no edit mode, the gear keeps what it holds.** On a phone, and on an empty
  board, the menu starts with Add service, on its own, then Board: *Rename board…* and
  *Hosts…*.
- **Light mode is a choice in the menu** (2026-12-21). Appearance › Theme is Dark or Light;
  dark is the default. It belongs to the browser, like the Apps and Hosts switch, not
  to `services.yaml`: a wall screen and a laptop can differ. The menu stays open on a choice,
  so the board can be seen changing. Logos are still picked to read on a dark tile, so in light
  mode one that would vanish (most of its visible pixels near white or pale grey, under 1.5:1 on the tile, such as
  Portainer's white P) keeps a dark plate under it. The page works that out itself
  (`logoPlate.ts`), so it covers app icons and uploads too, which have no second variant. Dark mode
  does the same with a pale plate (2026-12-31), for a logo that comes only in black, such as Radarr's
  frame. A bright mark on a dark disc or square, such as Plex's, reads as it is and gets none.
- **The board's name changes in edit mode**, by clicking it; on a phone or an empty board,
  from the gear's *Rename board…*. Either opens a small
  window with one field, filled with the name now and selected, so typing replaces it.
  Save writes the `name:` line in `services.yaml`, and the top bar and the browser tab
  follow; Cancel, Close and Escape leave it as it was. A blank name is refused in words
  under the field, with Save off until there is one; spaces at either end are dropped
  and runs of them closed up, and the window takes at most 60 characters. A hand edit
  of `name:` keeps working, and the window does not limit what was written by hand.
- **A section's name changes in edit mode too** (2026-12-28), from the pen on its header, as a
  host's card has: the header itself is the drag handle. It opens the same window as the board's
  name. Save writes it at once; the section keeps its services, place and width, and moves not
  saved yet stay. A name another section has is refused, as the two would be read back as one.
  Phones have no edit mode, so sections aren't renamed there.
- **The board comes out and goes back as one file.** The Backup section has
  *Download backup* and *Restore from backup…*. A backup is JSON
  (`homelabhome-backup-YYYY-MM-DD.json`): the board's name, its sections, services and hosts,
  integration keys included, since it is a full backup and is to be kept like one,
  and the uploaded logos inside it. Logos from dashboard-icons and the apps are left out;
  they are found again. Restoring reads the file first and shows what it holds
  against the board now, and anything it will leave out, in words; nothing changes
  until *Replace board*. A file that is not a backup is refused with the board
  untouched. Before replacing, the current `services.yaml` is copied to
  `backups/` on the volume (the window names the folder), keeping the last 10. It replaces the board; it never merges.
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
    button and its result. Leaving the key empty keeps a plain tile. An app that needs no key has a
    box to tick instead (2026-12-28): finding the app never changes a tile by itself. Disconnect is a button.
  - *Not recognised:* one line saying so, with "Connect it anyway" for an app that hides who
    it is until you log in. It is the only place an app is picked by hand.
  - *Either way* a new or changed connection is saved only once the app has accepted the key
    and said it is that app, so a tile can't be connected as the wrong one. An app that is
    down stops a new connection, not an edit to one that already worked.

Not built, and not planned in any order: a first-run wizard, Uptime Kuma as a source of status,
notifications and off-site services. What was worked out for them is in `history.md`.

## Apps and Hosts — two views of one board

Hosts was designed and built 2026-12-21. Apps answers "what can I open"; this answers "what runs
where", which is the question when a machine is down.

- **Apps is what you can open, and Hosts is every service** (2026-12-29), on the host it runs on. Both
  are drawn from the one list, live tiles and written-out addresses included. A service with no page is
  in Hosts alone, so neither view shows some of the background services and not others.
- **The switch says what each view shows** in its tooltips: "What you can open" and "Every service, by host". A phone
  has no tooltips, so the open view's line is written under the switch there.
  The switch starts with "View", as the two words alone could be pages or filters; that shows from 1360px and not in edit mode, where the bar needs the room. The choice is kept by each browser, and
  starts at Apps.
- **What Apps leaves out is never lost by it.** Moving tiles, or Optimize layout, there puts them back in their
  sections before saving. A search that finds nothing in Apps but something in Hosts offers to show it there.
- **Hosts is kept by hand.** It isn't filled in from Docker or the network: a service is on it once it is added.
- **A host can sit inside another**, drawn as a box in a box: NAS, then TrueNAS apps, then
  Portainer. A machine shows its own services in a column on the left and its boxes on the
  right; when there isn't room, and on a phone, the boxes go under them.
- **Services find their host by address, and never by DNS.** In order: the service's own
  `host:`, if that host exists; *Off network* for an external service; the host whose
  address is in either `url` or `secondary`, an IP before a name and then `secondary` first; *Unplaced*. Names behind a
  reverse proxy are not looked up, since they all lead to the proxy. A box has no address
  of its own, so what runs in it is ticked in the Hosts window or picked under Runs on.
- **Only hosts with something on them are drawn.** The same goes for Off network and
  Unplaced. A machine whose boxes hold services stays, even with none of its own.
  A new one with no address and nothing ticked would be saved and not seen, so its form says so
  first (2026-12-31).
- **The columns are worked out from the window.** Cards keep the hosts' order down each column, no column is squeezed below the width its
  widest card wants (that turned small hosts into towers one tile wide), and of what is
  left the shortest board wins. That is until cards are dragged (below).
- **Edit mode moves things here too** (2026-12-22, replacing "tiles are dragged only in
  Categories", now Apps). A bar shows where the drop lands, and the board keeps still until then. Done
  saves and Undo moves puts back, as in Apps.
  - *A tile* goes beside another, or last on a host when dropped on its card. On another host
    its Runs on changes, or goes back to Automatic where its address leads there anyway: it
    corrects the record, and doesn't move the app. Off network and Unplaced take only what
    belongs there. The order is this view's own (`hostOrder:`), so Apps keeps its order.
  - *A machine's card* goes into the columns you choose, by its header, Off network and
    Unplaced included. From the first drag the columns are kept (`hostColumns:`); neighbours
    in a column still share a row where they fit. Columns too wide for the window are worked
    out for that window, and taking `hostColumns:` off goes back to that for good.
  - *A box* moves among the boxes beside it. Only what has somewhere to go has a grip.
- **Optimize layout works here too** (2026-12-28), on this view alone: Apps stays as it was.
  It changes which column each card is in and the order of cards, boxes and tiles, and never which
  host a service is on or what a box is inside. A card's width is still worked out from the
  window, as nothing keeps one. Blank room here is also what is left under a card, or under a machine's
  own services, beside something taller. It sets `hostColumns:`, the order of `hosts:`, and `hostOrder:`
  on a host whose tiles it reordered. With no hosts there is no button.
- **Hosts are reordered in their window**, by dragging the grip or with the arrow keys on
  it, among the hosts beside them; a host's boxes go with it. Arranged cards keep their column, and follow the new order down it. *Inside* in its form is what
  moves it into another.
- **An untick that can't stick says so.** Unticking a service puts it back on Automatic. If
  its address would return it to the same host, the row says "Its address puts it back
  here" instead of the tick seeming to fail.
- **Renaming a host carries the services and boxes that name it. Removing one** puts its
  services back on Automatic, takes off the agents on it and moves its boxes up a level.
- **A hand edit can't break the board.** An unknown `host:` or `in:` is ignored but kept in
  the file, a repeated name counts once, and a loop of `in:` is cut at the first host in
  the list.
- **Runs on is hidden until there is a host**, so a board without them keeps the shorter form. The
  Hosts view then says "No hosts yet" and offers to add one.
- **An app can also run on other hosts** (2026-12-29): an agent on a Pi that reports to a page on the
  NAS. It is still one service with one `host:`, and `also:` lists the others.
  - *One tile in Apps*, as there is one app to open. Here each other host gets a plain 1×1
    tile, with what runs there under the name ("agent" unless said). It opens the app, as an
    agent has no page.
  - *Its status is its port*: up while it accepts a connection, at the host's address or the
    nearest one above it. Most agents speak nothing a browser would, so nothing is sent. It works for
    any app, with nothing to write for each. An open port isn't proof that the app can use the agent;
    where the app knows, its own tile says so (Dozzle's turns orange). With no port it is
    "not checked", in words, as an empty corner would look like an oversight.
  - *Edit mode* moves the tile by itself, and leaves the service where it is. It can't join another part of
    the same app on a host. Its pen opens the service's form, where **Also runs on** is.
  - *Separate installs stay separate services*: two Pi-holes have two pages and two addresses.
- **Left out on purpose:** lines between hosts, network discovery, and dragging a box into another host.

## Search — the board, filtered

Built 2026-12-21. It filters the board in place, rather than opening a list of results.

- **Every word typed must be somewhere in what the board knows of a service**: its name,
  its section, its address and secondary address, "no page" if it has none, or a host it runs on or also runs on (name, address and
  detail) and whatever that host is inside. So an IP, a port, a machine or a name all
  work, and `nas media` narrows one by the other. Schemes are not searched, since "http"
  would match everything. What matched is marked where the board shows it.
- **What is left keeps its size and its place.** The columns are still planned from the
  whole board, so nothing jumps as you type. A section, host or box with nothing left
  goes. The same query holds in both views, and each counts what it shows.
- **`/` goes to the field, Escape clears it.** Nothing is remembered between visits.
- **Enter opens a tile, and that tile is outlined** (2026-12-29), so `/`, `jelly`, Enter opens Jellyfin.
  It is one whose name starts with what was typed, then one with it in its name, then any match;
  the first on the board wins a tie. One with no page is passed over. On a phone Enter puts the
  keyboard away instead.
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
  the browser, and shown as *Saved*. It is only sent to an address the service already has. The browser never calls a service's API; the
  container does, and hands the browser only what the tile draws.
- **Live data never decides the dot.** *Is it up* stays the address check. A failed
  fetch shows on the tile in words ("can't read Jellyfin: key refused") while the dot
  can still be green.
- **A tile without its data falls back to its plain self**, never to an empty box.
- **Images go through the server** too (`/api/live/<service>/image/<ref>`), so a poster
  never needs the browser to reach the service or know its key.
- **The auth kinds of the apps worth a live tile** (listed in `history.md`) are what the field kinds must cover: an API
  key (as a query value or an `X-Api-Key` header), a bearer token, an app password,
  none at all (a garage-door controller), a login that returns a session or a JWT
  (AdGuard Home), and an OAuth client (Tailscale). Zigbee2MQTT, with no REST
  API, is the case that may need a module to own a connection (MQTT) rather than poll.
- **A key that must not travel in the clear doesn't** (2026-12-22, with TrueNAS). A module says so
  with `secure`, and its requests then only go over HTTPS, or not at all. Self-signed certificates
  are still accepted, so this keeps a key from being read on the way, not from an impostor.
- **A session is kept, and handed back** (2026-12-22, with Pi-hole). An app that signs in
  rather than taking a key has few sessions to give (Pi-hole: 16, shared with everyone on
  its pages). A module keeps one between runs, signs in again once when the app ends it,
  waits five minutes after a refused password, and signs out in `close` when its service
  is removed, stopped or changed and when the server stops. Runs of one service never
  overlap, so two can't sign in at once.

## Theme — Dracula

The palette is the [Dracula spec](https://draculatheme.com/spec), Classic. Where the
spec has a value for a role it is used; the rows marked *not in the spec* say why not.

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

Every text and background pair is at least 4.5:1.

Non-text marks, against 3:1: the edit border `#815CD6` is 3.3:1 on a tile and 3.0:1
on a card; the checking dot `#6272A4` is 3.4:1. Borders and dividers are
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

## Tiles — one size each

A service is **plain or connected**, and a connected tile comes in **exactly one size, whichever
its data fills**. Nobody picks a size, so there is nothing to resize on the board. A tile earns
live data when that answers a question you'd otherwise open the app for: a garage door does (is
it shut?), IT Tools doesn't (it's up, so what).

**The expand panel** (2026-12-20, with Jellyfin) is how a tile shows more without
growing. When a tile cuts its list, its header's count becomes a button ("+3 more"); it
opens the full view in a panel grown from the tile's corner, over the board, so
nothing on the board moves (a sheet from the bottom on a phone). It is a quick look, not a
step to finish, so the board is dimmed only behind the phone's sheet (2026-12-21). Escape, a click outside
or its close button put it away. Growing the tile itself was turned down: with data
every 10 s, the board would reflow under the pointer. The panel is one shared component;
an integration only supplies what goes in it. Because of it, prefer **small**.

**One rule for clicks** (2026-12-21): the tile opens the app, and anything that does something
else looks like a button or a link and lights up by itself. Posters on the tile are part of
the tile; the panel has one look for its button wherever it sits.

Two principles hold either way: **draw the thing, not a bar about the thing**, and
**when a list is too long, show the exceptions and count the rest**.

| Kind | Size | Used by |
|---|---|---|
| Plain | 1×1 | Every service that isn't connected |
| Connected, small | 2×1 | Dozzle, HDHomeRun, Homebridge, Jellyfin, Pi-hole, Portainer, ratgdo, TrueNAS, Uptime Kuma, UniFi |
| Connected, large | 2×2 | None yet |

**Jellyfin** (2026-12-20) is small: two streams with a bar each, transcodes first, in orange and
with the reason. When nothing plays it shows the counts, beside the posters of what was last
played, with a Recent button. A library scan is a few words in the header ("scanning 66%"), its
bar in the panel: it is routine, and takes minutes.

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
problems first, then the latest changes in whatever is left, so it is never blank.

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
- *Left out:* processor and memory (a request per container every time), ports and images.
- The page gets names, stacks, states and ages, never labels or environment variables, and
  every request is a GET. Portainer's community edition has no read-only token: one can do
  whatever its user can.

**TrueNAS** (2026-12-22) is small. The question is *is my storage healthy, and how much room is
left*. On an ordinary day each pool has its free space and a bar; with three or more the bars go and
the fullest are shown, and with one its last scrub takes the second row. On a low
tile the bars stay while they fit, which one pool's nearly always does. Problems take the rows
first, the broken before the worrying.

- *A problem has its reason*: "degraded" with "sdd faulted, 14 read errors", "91% full", or an
  alert's own words.
- *TrueNAS decides what is a problem*: a pool it calls unhealthy, and its alerts from warning up. There
  are no thresholds here, which would sooner or later disagree with its own. An alert about a pool is
  told in that pool's row, dismissed ones are left out, and notices are only in the panel.
- *The panel* has each alert in full, then every pool with its disks in trouble and its last scrub.
- *Free space is what files can use*, from the pool's root dataset; the pool's own size counts what
  its redundancy takes. It is in TiB, as TrueNAS writes it.
- *Left out:* processor and memory. A number for this second answers nothing you'd open TrueNAS for,
  and ZFS fills the memory on purpose. They were what the large size was for. Disk temperatures too:
  TrueNAS raises an alert for one that is too hot.
- *One connection is kept*, over its WebSocket API, as TrueNAS logs every sign-in and allows 20 a
  minute. It is asked once a minute. A dropped connection is made again once in the same run, and a
  refused key waits five minutes. 24.10 has only the older form of that API, so both are spoken. The
  REST one would be simpler, but is gone in 27.
- *The key never travels over plain HTTP*, where TrueNAS revokes it (from 25.04). An `http://` address
  is asked at `https://` on the same host; with a port of its own it is refused, rather than guess.

**Uptime Kuma** (2026-12-23) is small. The question is *is anything down, and what*. The tile always
has a number for up, down, pending and maintenance, zeros too. Over them is a bar for each monitor
(past 60, one for each state), or the monitors that are down by name: two, or one on a phone or a low
tile, and the button counts the rest.

- *Only down is orange.* Pending is failing but still being tried again, and maintenance is planned,
  so with those the header says "none down".
- *Paused has no number.* Kuma drops a paused monitor from its metrics, which are all an API key
  opens. Counting them would take the user name and password, which can change everything in Kuma. So
  the button says "23 monitors", never "all", and the panel says that paused ones aren't listed.
- *Why it is down, and since when*, aren't in the metrics either, so the tile doesn't say.
- *Groups are left out*: one is down when something in it is, so it would be counted twice.
- *Two monitors with one name stay two*: Kuma 2 numbers them, and in Kuma 1 what they watch tells
  them apart. In the panel each then has its kind of check beside its name.
- *The panel* has the numbers, then every monitor by state, problems first, with its response time.
- *A monitor's address never reaches the page.* It can hold a secret, as a push or heartbeat address
  does.
- *It decides no dots*, not even its own. HomeLabHome still checks each address itself.
- *The key goes over plain HTTP* where the address does, since Kuma has no HTTPS unless it is set up.
  It can only read the metrics.

An integration earns the large size the same way it earns live data at all: only
if the extra room answers a question you'd otherwise open the app for. With one answer,
a larger tile would be padding.

**UniFi** (2026-12-23) is small. The question is *is the network healthy, and how busy is it*. The tile
has the clients, split into wireless and wired; the internet, with its latency and how long it has been
up; and always a number for devices online, offline, in trouble and updating, zeros too. Problems take
the rows from the top: two by name, or one on a phone or a low tile, and the button counts the rest.
What loses its row goes to the foot.

- *The internet being down comes first*, then devices offline, then those in trouble: interrupted, or
  isolated. All of these turn the header orange. Updating doesn't, as it passes by itself.
- *Two APIs.* The devices and clients come from UniFi's official local API. That one doesn't say how the
  internet is, so that row comes from the older API behind UniFi's own pages, which takes the same key
  but isn't documented. When it doesn't answer, the busiest device has the row and nothing else changes.
- *Clients are only counted.* Their names and addresses stay on the server, and so do the public address
  and the provider, which the older API also sends.
- *One site.* The only one is used. With several, the optional Site field picks one, and Test connection
  lists their names.
- *Knowing it without a key.* UniFi OS runs other apps too, so its page isn't enough: only a console with
  Network asks for a key at Network's API.
- *The panel* has every device with its model, clients and state, problems first, then the clients and
  the internet.
- *Checked with Network 11.1 on a UniFi OS console.* Network installed without UniFi OS has other paths,
  and isn't covered.

**ratgdo** (2026-12-28) is small. The question is *is the garage door shut*. The tile draws the door as it
stands, and says its state, for how long, and when it was last the other way. Under that are the light and
whether remote controls work.

- *Open is orange*, and so are stopped part way, something in the sensor's way, and not knowing. Opening and
  closing aren't, as they pass by themselves.
- *It never moves the door.* The board has no login, so a button would open the garage for anyone on the
  network. The one request made is for its status.
- *After a restart* ratgdo may not know when the door last moved, and gives the time since the restart
  instead. The tile then says "since before restart".
- *A hidden door is an error, not a guess.* With "Protect sensitive status values" on, ratgdo sends
  "Auth required" for the state and "no" for the rest. The tile says its status is protected;
  [`live-tiles.md`](live-tiles.md) says which setting that is.
- *Only the HomeKit firmware* is covered. The ESPHome and MQTT ones have other APIs.
- *No panel*: nothing is left out. Its Wi-Fi name, addresses and pairing code never reach the page.

**HDHomeRun** (2026-12-28) is small. The question is *is a tuner free, and what are the others on*. Each tuner
has a box with its channel, or "Free", those in use first. The boxes stay when nothing is on, so the tile
is never blank. Under them are the number of channels, and a word when there is newer firmware.

- *Past four tuners* the header counts the rest, and the panel lists them all with their signal quality.
- *All in use isn't orange*: it is what the tuners are for.
- *Who is watching isn't shown.* HDHomeRun only knows an address, and that stays on the server, as does
  its account token.
- *A weak signal isn't called a problem*. The numbers start at nothing each time a channel is tuned.

**Homebridge** (2026-12-28) is small. The question is *is Homebridge running, is any child bridge down, and
are updates waiting*. Each bridge has a box with its state, its name and its plugin, the main one first
among equals and problems before it. Under them the foot names the updates, in cyan, and counts the plugins.

- *Down is orange*, the main bridge or a child. Starting isn't, as it passes, and a child bridge stopped by
  hand is said in grey: someone meant it.
- *Not running* is when Homebridge itself is down while its UI, which the dot checks, still answers. The
  child bridges go with it, so the tile has one box and says so in the foot.
- *Updates are news*: Homebridge, its UI, the plugins and Node.js, as the UI's own dashboard counts them.
  The header counts them when nothing is wrong, since a phone's tile has no foot.
- *Past three bridges* the header counts the rest, and the panel lists every bridge with its plugin and
  each update with its versions.
- *It signs in as a user*, and keeps the token between runs, as it costs Homebridge nothing. A refused
  password waits five minutes; Homebridge locks a user out after ten in a row. A non-admin user can read
  all of this, so `live-tiles.md` recommends one. A user with 2FA can't be used.
- *It never signs out.* Signing out with a token ends every session that user has, in every browser.
  The token runs out by itself, after the UI's session timeout.
- *Only ever read*: nothing restarts, updates or changes config. The child bridges' answer carries each
  one's pairing PIN, setup code and MAC address, and none of them reach the page.
- *Checked with Homebridge 2.6 and its UI 5.31.* Older UIs have the same paths, but weren't tried.

**Dozzle** (2026-12-29) is small. The question is *which apps are logging errors, and when did it start*.
The two containers with the most errors in the last 24 hours each have a count, how long since the last one,
and a bar for each hour. With one, its bars take the whole tile; with none, the two busiest logs have the rows,
in lines and quieter bars, so the tile is never blank.

- *Errors aren't orange.* Most apps log a few on an ordinary day, so the tile would nearly always be. The bars
  say what a total can't: steady, one burst, or just started.
- *A machine Dozzle can't reach is orange*, as its errors are missing from the count.
- *No log line reaches the page*, here or in the panel. One can hold a token or an address, and the board has
  no login, so it would go round Dozzle's own. That is also why it is small: only the messages would need the room.
- *Dozzle decides what is an error*, and counts it. Nothing here reads a log.
- *Whole hours by the clock*, so a bar doesn't change once its hour is over, and "3h ago" is as close as it gets.
- *Names are shortened* where Docker Compose made them up: "ix-pihole-pihole-1" is "pihole".
- *A container made again starts from nothing*, as Docker drops its old log with it.
- *The panel* has every container with its machine and its lines, those with errors first, with their bars.
- *It signs in as a user*, and keeps the session between runs. One with `roles: none` can read all of this. A
  refused password waits five minutes. Only Dozzle's own sign-in works, or none: not OpenID Connect or a proxy's.
- *The API isn't documented*; these are the requests Dozzle's own page makes. Checked with 11.6.7. Counting by the
  hour came with 11.3.

**The grid.** Plain tiles are square, 150px where the window has room and down to 104px where
it doesn't, 10px apart; a connected one spans two columns, or two of each. Cards are up to four
tiles across, or wider where a column has to be to fit the height, 16px apart, with 12px inside
them. Tiles are packed with `grid-auto-flow: dense`, or gaps are left as soon as a wide one is
added. On a phone they go three across, and a connected tile takes the whole row.

**Planning the columns** tries every way to split the sections into one to four columns, at each
tile size it considers (`layout.ts`). Each run of sections is measured once, and the plan is
made again only when a tile, a section or the window changes, not on every pushed update.

**Optimize layout** (`optimize.ts`, and `optimizeHosts.ts` for the Hosts view) plans each arrangement it tries with that same code, so what it
judges is what will be drawn. Trying them all is too slow on a board of many sections: it starts from the
best few ways to cut the sections into columns, and improves each by moving or swapping a card or
changing a column's width until nothing helps. So it finds a good arrangement, not always the best there is.

## The demo board

HomeLabHome's demo board is made up: 23 common self-hosted apps in four sections, which
`src/server/seed.ts` writes to an empty volume. Its addresses are documentation addresses
(192.0.2.0/24, RFC 5737) and `example.lan` names, so none of them belongs to a real
network. The same goes for every example here.

None of it answers, so a first start is a board of red tiles. A note above the board says why, and
has *Clear the demo* (2026-12-30), which asks for a second click. It takes off the services and
hosts that are still as the demo has them, and its name; what was added or changed stays, with
any demo host it is on. `services.yaml` is copied to `backups/` first, as for a restore. Nothing records
that a board is the demo: the note is there while a demo service at a made-up address is
(`src/server/demo.ts`). Tailscale's address in the demo is real, so on its own it doesn't count.
