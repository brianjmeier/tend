ID: TUN-1
Status: done
Landed: 661d9b008b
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

**Done**:

- A request to this computer (`localhost`, `127.x.x.x`, `::1`) never goes
  through a proxy. The rule is in the world's HTTP adapter
  (`packages/world/src/real.ts`), so it holds for every request the daemon
  sends to this computer, not only for tunnels. `toolkits/tunnels/index.ts`
  did not change.
- Tried on 22 December with real `ssh` and a throwaway `sshd` on 127.0.0.1,
  and a proxy that answers everything. A free port opened on both addresses. A
  port with a program on it was refused, on either address. A program that
  says nothing was refused after 15 seconds, and so was a tunnel with nothing
  behind it. The proxy saw no request.

**Not checked**:

- The installed app, and a real remote machine.
- Linux.
