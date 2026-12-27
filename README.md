# WireGuard Endpoints for LuCI

Switch between WireGuard servers from the OpenWrt web interface. If the new server does not answer, the last working one comes back by itself.

![Screenshot](docs/screenshot.png)

## What it does

- Lists all servers of every WireGuard interface, one table per interface.
- Switches to another server with one click.
- Shows the current public IP and country of the active server, checked through the tunnel at `1.1.1.1` each time the page is opened.
- Goes back to the previous server if there is no handshake within 10 seconds.
- Shows when each server was last tried: green if it worked, red if it failed.
- Shows the data transferred since the tunnel was started.
- Adds, edits and deletes servers.

## Status

In development. Tested on OpenWrt 25.12.2 (x86/64). Support for [PBR](https://docs.openwrt.melmac.net/pbr/) is being reworked and not fully tested yet.

## Install

Download the `.apk` from [Releases](https://github.com/0xf800/luci-app-wg-endpoints/releases) and copy it to the router:

```sh
scp -O luci-app-wg-endpoints-*.apk root@192.168.1.1:/tmp/
ssh root@192.168.1.1 "apk add --allow-untrusted /tmp/luci-app-wg-endpoints-*.apk"
```

Log out of LuCI, log in again and open **Network > WireGuard Endpoints**.

The package is the same for all routers. It needs OpenWrt 25.12 or newer and a configured WireGuard interface.

## How a switch works

1. The new server is selected, but not saved yet.
2. The interface is restarted.
3. Handshake: the change is saved and the public IP is checked through the tunnel, at `1.1.1.1`.
4. No handshake within 10 seconds: the change is dropped and the interface is restarted with the previous server.

Nothing is written to `/etc/config/network` until the new server works. A power loss during a switch leaves the last working settings in place.

## Good to know

- An interface with more than one active peer, like a server for your phones, is only mentioned on the page. A switch there is refused.
- One server per interface is active, the others have `option disabled '1'`. The active one cannot be edited or deleted.
- A switch is refused while there are unsaved network changes.
- The last result for each server is kept in `/etc/wg-endpoints.last`, also after a firmware upgrade.
- Every switch is in the system log: `logread -e wg-endpoints`

## Development

Pull requests are welcome, please open them against the `testing` branch. GitHub Actions builds the package on every push.

## License

[Apache-2.0](LICENSE)
