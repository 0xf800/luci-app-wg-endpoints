# WireGuard Endpoints for LuCI

Switch between WireGuard servers from the OpenWrt web interface. If there is no internet through the new server, the last working one comes back by itself.

![Screenshot](docs/screenshot.png)

- One table per WireGuard interface, one click to switch.
- Shows the public IP and country of the active server in green, and the last known ones of the others in grey.
- Shows when each server was last tried: green if it worked, red if it failed.
- Shows the uptime and the traffic of the interface. A list can be folded to one line.
- Adds, edits and deletes servers.
- Private keys are never sent to the browser.
- **Store less information** is for those who do not want the router to remember old public IPs and traffic.

## Install

Needs OpenWrt 25.12.2 or newer and a WireGuard interface with at least one server (peer). The package is the same for all routers.

Download the `.apk` from [Releases](https://github.com/0xf800/luci-app-wg-endpoints/releases) and copy it to the router:

```sh
scp -O luci-app-wg-endpoints-*.apk root@192.168.1.1:/tmp/
ssh root@192.168.1.1 "apk update; apk add --allow-untrusted /tmp/luci-app-wg-endpoints-*.apk"
```

Log out of LuCI, log in again and open **Network > WireGuard Endpoints**.

## How a switch works

1. The interface changes to the new server without a restart, so other tunnels and services like [PBR](https://github.com/mossdef-org/pbr) are not interrupted.
2. The new server works if there is a handshake within 10 seconds and `1.1.1.1` can be reached through the tunnel. Only then it is saved.
3. If not, the previous server is used again.

## Good to know

- **This is not a kill switch.** It does not block traffic outside the tunnel.
- Only one server per interface can be active. An interface with more active peers, like a server for your phones and remote devices, cannot be switched here.
- All servers of an interface use the private key of that interface. If your VPN provider gives you a separate key for each server, add one interface per key.
- Several peers can have the same public key. Some VPN providers do this, and switching between them works.
- Servers added on this page carry only IPv4. IPv6 traffic does not go through them.
- A switch is refused while there are unsaved network changes.
- Set `option tunlink 'wan'` on the interface if its name is before `wan` in the alphabet, like `proton`. Without it OpenWrt can route the new server through the tunnel itself, and the interface has to be restarted on a switch.
- PBR ignores a switch only if both servers have the same `route_allowed_ips`. Servers added on this page have it set to `1`.
- The public IP is checked at `1.1.1.1` through the tunnel each time the page is opened.
- `/etc/wg-endpoints.last` keeps the time and result of the last switch to each server, its public IP and traffic. With **Store less information** only the time and result are kept.
- Every switch is in the system log, with the names of the servers and without IP addresses: `logread -e wg-endpoints`

**[Try the live demo](https://0xf800.github.io/luci-app-wg-endpoints/)** with invented data, no router needed.

## Development

Pull requests are welcome, please open them against the `testing` branch. GitHub Actions builds the package on every push.

## License

[GPL-3.0](LICENSE)

"WireGuard" is a registered trademark of Jason A. Donenfeld. This project is not affiliated with or endorsed by him or the WireGuard project.
