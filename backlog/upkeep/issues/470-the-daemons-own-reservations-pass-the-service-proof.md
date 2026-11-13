# UPK-470 — The daemon's own CPU and memory reservations pass the service proof, and an unreachable machine says why

ID: UPK-470
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-668 (report 335). After alpha.258 the devbox daemon's `reserve()` wrote a second runtime drop-in, 50-CPUWeight.conf, beside 50-MemoryMin.conf. The Mac's remote user service proof accepted only the one MemoryMin drop-in, and systemd also reported NeedDaemonReload=yes, so every connect to dev-brian was refused for about 45 minutes. The surfaces said only "unreachable"; the refusal was in the Mac's daemon.log alone.

NeedDaemonReload came from `set-property` itself. Checked on the devbox's systemd 255 with a throwaway unit: set-property records drop-ins in the order it is given them, and the manager compares that with the on-disk list sorted by name. MemoryMin then CPUWeight gives `yes`; CPUWeight then MemoryMin gives `no`. When a drop-in is added after the last reload (MemoryMin-only upgraded to both), it is `yes` until a daemon-reload. The deploy's unit write is not involved.

## What

- `machines/daemon-reservations.ts` declares the daemon's runtime reservations once. `reserve()` builds its `set-property` argv from it, in drop-in name order. The proof accepts DropInPaths only when each is one of those drop-ins in the unit's runtime control directory, once, with exactly the body set-property writes.
- `reserve()` runs `systemctl --user daemon-reload` only when NeedDaemonReload was `no` before its set-property and `yes` after. The proof still refuses NeedDaemonReload=yes.
- A proof or prerequisite refusal carries a plain cause ("its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)"). The machine's connection state carries it as `cause`, the status line says it in place of the reason, and the machine's unreachable answers end with it.
- The 10-minute out-of-reach alert is split into its own report (keeper).
- The generated Rust wire (`dioxus/crates/tend-wire/src/gen`) was already behind main before this change, so it was not regenerated here; `cause` reaches it with the next regeneration.

## Comments

Landed in the commit that carries this ticket (`Upkeep: R-668 · UPK-470`).
