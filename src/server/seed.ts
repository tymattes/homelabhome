// The first services.yaml, written when the volume has none and no SEED_BACKUP or
// SEED_FILE is given (see seed-data.ts): a made-up demo board in the shape of the v1
// board (design/wireframes/V1Board.dc.html). Its addresses are documentation addresses
// (RFC 5737, 192.0.2.0/24) and example.lan names, so none of them answer.
export const SEED_YAML = `# HomeLabHome services. The add/edit form writes this file, and hand edits work too:
# HomeLabHome picks up changes within a couple of seconds.
#
# Each service: name, url, and optionally
#   direct: the app's own address, when url goes through a reverse proxy. It is checked too,
#           decides whether the app is up, and is what the tile opens while url doesn't answer
#   icon:   a dashboard-icons name (https://dashboardicons.com); leave it out to use the app's own icon
#   logo:   an uploaded image (set by the form)
#   kind:   tracked (left out: requested once a minute), shut-down (shown "stopped": on the network
#           but off) or external (off the network); only tracked is requested
# At the top, addresses: name, direct or both writes those addresses on the tiles.
# A section's columns is how many tiles across its card is (2 to 4).
# A section's lane is which board column its card sits in (1, 2, …). Dragging a card in
# edit mode sets it on every section; leave it off every section to have the board
# work the columns out.
name: Demo Homelab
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
      - name: Garage door
        url: http://192.0.2.40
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
      - name: Syncthing
        url: http://192.0.2.10:8384
        icon: syncthing
  - name: Tools
    services:
      - name: Jellyfin
        url: http://192.0.2.10:8096
        icon: jellyfin
      - name: Immich
        url: http://192.0.2.10:2283
        icon: immich
      - name: Paperless-ngx
        url: http://192.0.2.10:8000
        icon: paperless-ngx
      - name: Gitea
        url: http://git.example.lan
        icon: gitea
      - name: Grafana
        url: http://192.0.2.11:3000
        icon: grafana
      - name: Audiobookshelf
        url: http://192.0.2.10:13378
        icon: audiobookshelf
      - name: FreshRSS
        url: http://rss.example.lan
        icon: freshrss
      - name: Vaultwarden
        url: https://vault.example.lan
        icon: vaultwarden
      - name: Speedtest Tracker
        url: http://192.0.2.11:8765
        icon: speedtest-tracker
      - name: IT Tools
        url: http://192.0.2.11:8090
        icon: it-tools
      - name: Recipe Box
        url: http://recipes.example.lan/sign-in
`
