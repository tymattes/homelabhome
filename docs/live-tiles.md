# Live tiles

Ten apps can show live data on their tile. HomeLabHome recognises the app at a service's address,
whatever the service is called.

**To connect one:** Edit board › click its tile › **Live data**. Fill in the key, press
**Test connection** and save. An app that needs no key has a box to tick instead.

| App | Version | What the tile shows | Orange when | Asked every |
|---|---|---|---|---|
| [Dozzle](#dozzle) | 11.3 or later | The containers logging the most errors in the last 24 hours, by the hour | Dozzle can't reach a machine | 2 min |
| [HDHomeRun](#hdhomerun) | Any with its web page | Each tuner: free, or its channel | Never | 10 s |
| [Homebridge](#homebridge) | UI 5 | Whether it and its child bridges are running, and which updates are waiting | A bridge is down | 30 s |
| [Jellyfin](#jellyfin) | | Who is watching what, or the library and what was last played | A stream is transcoding (that stream only) | 10 s |
| [Pi-hole](#pi-hole) | 6 | Whether it is blocking, and how much in the last 24 hours | It isn't blocking | 15 s |
| [Portainer](#portainer) | 2 | Containers in trouble and why, then the latest changes | A container is in trouble, or an environment doesn't answer | 30 s |
| [ratgdo](#ratgdo) | HomeKit firmware | Whether the garage door is shut, and since when | It is open, stopped part way, blocked or unknown | 10 s |
| [TrueNAS](#truenas) | 24.10 or later | The room left in each pool | A pool or an alert wants a look | 1 min |
| [UniFi Network](#unifi-network) | On a UniFi OS console | Clients, the internet, and devices by state | The internet or a device is down or in trouble | 1 min |
| [Uptime Kuma](#uptime-kuma) | 1.21 or later | Monitors up, down, pending and in maintenance | A monitor is down | 30 s |

On every one of them:

- HomeLabHome only reads. No tile can restart, open or change anything.
- The tile opens the app. When there is more to show, a button on it opens a panel.
- The status dot is still the address check. If the data can't be read, the tile says why.
- Keys stay on the server, but [anyone who can open the board can download them](../README.md#security).
  Use the most limited key the app offers.

## Setting up each app

The names in `code` are for [`services.yaml`](../README.md#servicesyaml), under `integration:`.
The form fills them in for you.

### Dozzle

Its agents can have tiles of their own in the Hosts view, up or not as Dozzle says:
[An app on more than one host](../README.md#an-app-on-more-than-one-host).

`type: dozzle`, with `username` and `password` if it has a sign-in.

Best a user of its own in Dozzle's `users.yml`, with `roles: none`, which can read logs and
nothing else. Left empty, `roles` gives every permission. Only Dozzle's own sign-in works, or
none. Errors are only counted: no log line reaches the board.

### HDHomeRun

`type: hdhomerun`. No key.

### Homebridge

`type: homebridge`, with `username` and `password`.

Best a user of its own: User Accounts › Add User, with Administrator off. A user with 2FA on can't
be used, as Homebridge asks for a code at every sign-in.

### Jellyfin

`type: jellyfin`, with `apiKey`: Dashboard › API Keys.

### Pi-hole

`type: pihole`, with `password`: Settings › Web interface / API, in Expert mode › Configure app
password. There is only one, so a new one replaces it.

### Portainer

Its agents can too, matched to Portainer's environments.

`type: portainer`, with `token`: My account › Access tokens.

A token can do whatever its user can. Containers that user can't see are only counted.

### ratgdo

`type: ratgdo`. No key.

"Protect sensitive status values" has to be off in ratgdo's settings, as it is unless you turned it
on. The ESPHome and MQTT firmwares aren't supported.

### TrueNAS

`type: truenas`, with `apiKey`.

**On 25.04 or later**, a key can do what its user can, so make a read-only user for it:

1. Credentials › Groups: add a group with the **Read-Only Administrator** privilege.
2. Credentials › Users: add a user in that group.
3. On that user's row, View API Keys › **Add**.

**On 24.10**, a key made on its pages can do anything. Make one limited to the four calls the tile
needs in its shell, as an administrator. The answer holds the key, which is shown once:

```sh
midclt call api_key.create '{"name": "homelabhome", "allowlist": [
  {"method": "CALL", "resource": "alert.list"},
  {"method": "CALL", "resource": "pool.query"},
  {"method": "CALL", "resource": "pool.dataset.query"},
  {"method": "CALL", "resource": "system.info"}]}'
```

Updating to 25.04 or later revokes that key, so make a new one then, as above.

**The key only travels over HTTPS**, as TrueNAS revokes one that arrives without it:

- `http://192.0.2.10` is asked at `https://192.0.2.10`. A self-signed certificate is fine.
- If HTTPS is on another port, give that address: `https://192.0.2.10:8443`.
- Behind a proxy, add TrueNAS's own IP as the secondary address. A proxy that passes the key on
  over HTTP gets it revoked too, and HomeLabHome can't tell.

### UniFi Network

`type: unifi`, with `apiKey`: in UniFi Network's settings, under Integrations. If there are several
sites, add `site`; Test connection lists them.

The key can change things in UniFi too. It is only sent over HTTPS. UniFi Network installed without
UniFi OS isn't supported.

### Uptime Kuma

`type: uptime-kuma`, with `apiKey`: Settings › API Keys › Add API Key.

It can only read the metrics, which then no longer open with your user name and password. Paused
monitors aren't in them, so the tile can't count those.

## Adding another

[integrations.md](integrations.md) says how, file by file.
