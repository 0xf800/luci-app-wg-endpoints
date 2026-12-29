# WireGuard Endpoints for LuCI

Switch between WireGuard servers from the OpenWrt web interface. If there is no internet through the new server, the last working one comes back by itself.

![Screenshot](docs/screenshot.png)

## What it does

- Lists all servers of every WireGuard interface, one table per interface.
- Switches to another server with one click.
- Shows the current public IP and country of the active server, checked through the tunnel at `1.1.1.1` each time the page is opened.
- Goes back to the previous server if the new one does not work.
- Shows when each server was last tried: green if it worked, red if it failed.
- Shows the data transferred since the tunnel was started.
- Adds, edits and deletes servers.

## Status

Tested on OpenWrt 25.12:

- x86/64, without PBR.
- EdgeRouter X SFP, together with [PBR](https://github.com/mossdef-org/pbr) 1.2.2. A switch took 1 to 7 seconds and PBR was not restarted.

## Install

> [!NOTE]
> This page describes the next release, `v1.0.0`. Only the older test version [`v1.0.0-r8`](https://github.com/0xf800/luci-app-wg-endpoints/releases/tag/v1.0.0-r8) can be downloaded for now. It stops PBR and restarts the interface on every switch, checks only the handshake, and cannot edit servers.

Download the `.apk` from [Releases](https://github.com/0xf800/luci-app-wg-endpoints/releases) and copy it to the router:

```sh
scp -O luci-app-wg-endpoints-*.apk root@192.168.1.1:/tmp/
ssh root@192.168.1.1 "apk add --allow-untrusted /tmp/luci-app-wg-endpoints-*.apk"
```

Log out of LuCI, log in again and open **Network > WireGuard Endpoints**.

The package is the same for all routers. It needs OpenWrt 25.12 or newer and a configured WireGuard interface.

## How a switch works

1. The new server is selected, but not saved yet.
2. The interface changes to it without a restart, so other tunnels and services like PBR are not interrupted.
3. The new server works if there is a handshake within 10 seconds and `1.1.1.1` can be reached through the tunnel. Only then the change is saved.
4. If not, the change is dropped and the previous server is used again.

Nothing is written to `/etc/config/network` until the new server works. A power loss during a switch leaves the last working settings in place.

## Good to know

- An interface with more than one active peer, like a server for your phones, is only mentioned on the page. A switch there is refused.
- One server per interface is active, the others have `option disabled '1'`. The active one cannot be edited or deleted.
- A switch is refused while there are unsaved network changes.
- PBR ignores a switch only if both servers have the same `route_allowed_ips`. Servers added on this page have it set to `1`.
- This is not a kill switch. It does not block traffic outside the tunnel.
- Set `option tunlink 'wan'` on the interface if its name is before `wan` in the alphabet, like `proton`. Without it OpenWrt can route the new server through the tunnel itself, and the interface has to be restarted on a switch.
- The last result for each server is kept in `/etc/wg-endpoints.last`, also after a firmware upgrade.
- Every switch is in the system log: `logread -e wg-endpoints`

## Development

Pull requests are welcome, please open them against the `testing` branch. GitHub Actions builds the package on every push.

## License

[GPL-3.0](LICENSE)
