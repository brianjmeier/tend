# 17 — Machines: ssh() end to end

Status: ready-for-agent
Blocked by: 08, 09
Plan: §10 (machines, connection model, provisioning), §7 (hosting
procedures), §2 (Machine, Daemon)

The second daemon binary, the one tunnel, the merged stream — against
the devbox (`dev-brian`, linux x64).

## What must be true

- `Machine` interface as §10; identity from `ssh -G` resolution; one
  master connection per machine (ControlMaster/ControlPath), Tend
  supervising reconnects with backoff, narrated on the frame.
- Provision: probe → upload carried binary → start → retire-and-replace
  on build mismatch → tunnel to a local path.
- `host.sync` + `host.activate`: fingerprinted context dir into the
  remote state directory, activated over the wire, machine identity
  told; discovery walks only the user's computer.
- Stream merge: reading daemon renumbers revisions; contexts order
  stable across merged streams; unreachable machine → last merged state
  + `reconnecting` frame; calls answer the speakable error.
- Verbs/commands on remote contexts ride the tunnel; accept resolves at
  the hosting daemon. Take-over wraps the remote attach argv in the
  master connection's ssh argv.
- `provisioning` frame narrates while it works; laptop closed → remote
  keeps looping; reconnect reads current snapshot.
- v1: machine-per-context; sessions cannot leave their machine.

## Notes

Needs the devbox up; sequence late but before the daily driver.

Inherited from the arc-B review (must land with this ticket): the
shipped adapters pass the launch env — session credential included —
as `/usr/bin/env` words on a command line, visible via ps and
serialized into zellij's resurrection state. Acceptable single-user;
not on a shared machine. tmux ≥ 3.2 takes `new-session -e`; zellij
needs an env-file or wrapper vehicle.
