// The first services.yaml, written when the volume has none and no SEED_BACKUP or
// SEED_FILE is given (see seed-data.ts): a made-up demo board. Its addresses are documentation addresses
// (RFC 5737, 192.0.2.0/24) and example.lan names, so none of them answer.
export const SEED_YAML = `# HomeLabHome services. The add/edit form writes this file, and hand edits work too:
# HomeLabHome picks up changes within a couple of seconds.
#
# Each service: name, url, and optionally
#   secondary: another way to reach the same app, such as its IP and port. Both are checked:
#           the app is up if either works, and the tile opens the first that does
#   icon:   a dashboard-icons name (https://dashboardicons.com); leave it out to use the app's own icon
#   logo:   an uploaded image (set by the form)
#   kind:   tracked (left out: requested once a minute), stopped (on the network but off) or
#           external (off the network); only tracked is requested
#   page:   false for one with no page to open, such as a reverse proxy: it is in the Hosts view
#           only, and url: may be a port to check (tcp://192.0.2.10:9000) or left out
#   host:   the host it runs on, by name; leave it out to have it placed by its address
#   also:   other hosts it has a part on, such as an agent, each with host: and optionally
#           as: (what runs there) and port: (a TCP port to check there)
# At the top, addresses: main, secondary or both writes them on the tiles.
# A section's columns is how many tiles across its card would like to be (2 to 4); the
# board may draw it wider or narrower to fit the window.
# A section's lane is which board column its card sits in (1, 2, …). Dragging a card in
# edit mode sets it on every section; leave it off every section to have the board
# work the columns out.
#
# hosts: lists the machines the services run on, for the Hosts view. Each has a name, and optionally
#   address: its IP or hostname; services at that address go there by themselves
#   detail:  shown beside the address
#   in:      the name of the host this one is inside
name: Demo Homelab
hosts:
  - name: NAS
    address: 192.0.2.10
    detail: TrueNAS, 4-bay
  - name: TrueNAS apps
    in: NAS
  - name: Portainer
    in: TrueNAS apps
  - name: Mini PC
    address: 192.0.2.11
    detail: Debian, Docker
  - name: DNS Pi 1
    address: 192.0.2.53
    detail: Pi 2B
  - name: DNS Pi 2
    address: 192.0.2.54
    detail: Pi 3B
  - name: Router
    address: 192.0.2.1
    detail: UniFi
  - name: Home Pi
    address: 192.0.2.20
    detail: Pi 4B
  - name: Devices
    detail: Things with an address of their own
sections:
  - name: Network
    columns: 2
    services:
      - name: UniFi OS
        url: https://192.0.2.1
        icon: unifi
      - name: Tailscale
        url: https://login.tailscale.com/admin
        icon: tailscale
        check: false
        kind: external
      - name: Pi-hole
        url: http://192.0.2.53/admin
        icon: pi-hole
      - name: AdGuard Home
        url: http://192.0.2.54:3000
        icon: adguard-home
  - name: Home Automation
    columns: 2
    services:
      - name: Home Assistant
        url: http://192.0.2.20:8123
        icon: home-assistant
      - name: Node-RED
        url: http://192.0.2.20:1880
        icon: node-red
      - name: Zigbee2MQTT
        url: http://192.0.2.21:8080
        icon: zigbee2mqtt
        host: Devices
      - name: Garage door
        url: http://192.0.2.40
        host: Devices
  - name: Hosting / NAS
    services:
      - name: Uptime Kuma
        url: http://192.0.2.10:3001
        icon: uptime-kuma
      - name: TrueNAS
        url: http://192.0.2.10
        icon: truenas
      - name: Portainer
        url: https://192.0.2.10:9443
        icon: portainer
        host: TrueNAS apps
      - name: Syncthing
        url: http://192.0.2.10:8384
        icon: syncthing
        host: TrueNAS apps
  - name: Tools
    services:
      - name: Jellyfin
        url: http://192.0.2.10:8096
        icon: jellyfin
        host: TrueNAS apps
      - name: Immich
        url: http://192.0.2.10:2283
        icon: immich
        host: TrueNAS apps
      - name: Paperless-ngx
        url: http://192.0.2.10:8000
        icon: paperless-ngx
        host: Portainer
      - name: Gitea
        url: http://git.example.lan
        icon: gitea
        host: Portainer
      - name: Grafana
        url: http://192.0.2.11:3000
        icon: grafana
      - name: Audiobookshelf
        url: http://192.0.2.10:13378
        icon: audiobookshelf
        host: TrueNAS apps
      - name: FreshRSS
        url: http://rss.example.lan
        icon: freshrss
        host: Portainer
      - name: Vaultwarden
        url: https://vault.example.lan
        icon: vaultwarden
        host: Portainer
      - name: Speedtest Tracker
        url: http://192.0.2.11:8765
        icon: speedtest-tracker
      - name: IT Tools
        url: http://192.0.2.11:8090
        icon: it-tools
      - name: Recipe Box
        url: http://recipes.example.lan/sign-in
        host: Portainer
`
