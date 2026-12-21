---
title: Access from other devices
description: Put a TLS proxy in front of the entrance to use Atlas on the local network, on a server with a domain, or behind a proxy on another machine.
sidebar:
  order: 2
---

By default, everything binds only to `127.0.0.1`. To reach Atlas from another device, put a TLS proxy in front of the entrance. The entrance refuses to listen outside the machine without an `https` origin.

## On the local network

Phones and tablets on the same network: keep the entrance on `127.0.0.1:8780`, have Caddy listen only on the network address with `tls internal` (the device warns about the certificate the first time), and add to `~/.config/atlas/entrada.env`:

```
ATLAS_ENTRADA_ORIGENS_EXTRAS=https://<ip>:<port>
ATLAS_ENTRADA_PROXY_CONFIAVEL=1
```

Then run `systemctl --user restart atlas-entrada`. The main origin stays `http://localhost:8780`. Open the firewall only to the network's range. If you have not created the administrator account yet, create it with `./criar-admin.sh` in the Atlas folder: with the proxy on, the screen does not create the first account.

## On a server with a domain

Keep the entrance on `127.0.0.1:8780` and put Caddy in front of it (`deploy/Caddyfile.exemplo`). It gets the certificate by itself, with only a regular DNS record pointing at the server. In `entrada.env`:

```
ATLAS_ENTRADA_ORIGEM=https://<your domain>
ATLAS_ENTRADA_PROXY_CONFIAVEL=1
```

Then run `systemctl --user restart atlas-entrada`. Packages that were already running accept the new address without a restart; restart them (`systemctl --user restart 'atlas-core@*' 'atlas-web@*'`) only so that their notices and redirects also use the domain.

In this case the administrator is set up on the server with `./criar-admin.sh`, in the Atlas folder (it asks for the name and the password). The first-access screen only exists while the entrance is closed to the machine itself, so nobody gets there before you.

## With the proxy on another machine

A Traefik or Caddy on another server, talking to the entrance over the network. The entrance must also listen on the network address, and then it can only trust what comes from the proxy. In `entrada.env`:

```
ATLAS_ENTRADA_ORIGEM=https://<the name the proxy serves>
ATLAS_ENTRADA_ENDERECO=127.0.0.1,<this machine's address on the proxy's network>
ATLAS_ENTRADA_PROXY_CONFIAVEL=<the address the proxy connects from>
```

`127.0.0.1` stays in the list because Atlas itself talks to the entrance through it: the Copilot, the `atlas` command on this machine and a local Caddy. Prefer this list to `0.0.0.0`: with `0.0.0.0`, the entrance also answers on a VPN or on this machine's containers. Open the port in the firewall only to the proxy.

## What `ATLAS_ENTRADA_PROXY_CONFIAVEL` accepts

The `X-Forwarded-For` and `X-Forwarded-Proto` headers say where the request came from and whether it arrived over `https`. The entrance only trusts them when the connection comes from a proxy in this list; from any other address, the connection's own address and protocol apply. From `X-Forwarded-For`, the last address counts, which is the one the proxy added.
- `1`: the proxy is on this machine (the Caddy in the examples above).
- Addresses or ranges, separated by commas, such as `192.0.2.10` or `192.0.2.0/24`: a proxy on another machine. The machine itself still counts.
- Empty or `0`: no proxy.

A value that is neither an address nor a range stops the entrance from starting, with a message saying what to fix. With the entrance open to the network and only `1`, it starts but warns in the log: without the proxy's address, the login attempt limiter counts every access as coming from the proxy.

## Taking over a session from another device

The take-over button opens the terminal or Herdr on the screen of the machine where Atlas runs, not on the device you are using. From afar, choose "Só copiar" (copy only) in Configuração › Atlas and paste the command into a terminal connected over SSH to that machine.

## What does not exist yet

Single sign-on, a second factor, and taking over the session directly on the device you are using.

Before opening Atlas to the network, read the [security model](/docs/reference/security-model/).
