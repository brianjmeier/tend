ID: TUN-1
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: tunnels

# A tunnel opens where the daemon has an HTTP proxy

**Why**: Before it opens a tunnel, Tend asks both addresses of `localhost`
whether a program already has the port (`isTaken` in
`toolkits/tunnels/index.ts`). It asks over HTTP. With `HTTP_PROXY` set in the
daemon's environment, and `NO_PROXY` without `127.0.0.1` and `::1`, the proxy
answers instead, so every free port counts as taken and every tunnel is
refused.

Seen on 22 December with `NO_PROXY=localhost`, and with
`NO_PROXY=localhost,127.0.0.1`. Nothing in Tend sets these for the daemon, so
it takes a machine that sets them itself.

**What**:

- Whether a port is taken does not depend on a proxy: a plain connection, or
  a request that goes around it.
- The check that the tunnel's own address answers goes the same way.

**How to verify**:

- With the variables above and a proxy that answers everything, a free port
  opens and a port with a program on it is refused.
- A program that takes the connection and says nothing is still refused
  within 15 seconds.
