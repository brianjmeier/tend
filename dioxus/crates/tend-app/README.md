# tend-app

The Dioxus desktop proof of concept. It reads one daemon's board stream, lists every
session, and for the picked session draws its first board as SVG and polls its chat
through `sessions.transcript`. `html`, `mermaid` and `file` shapes show as dashed
placeholders.

- `src/model.rs`: `view_model(snapshot, picked, transcript)` builds the `ViewModel`.
  All the mapping lives here and is tested in `tests/view_model.rs`.
- `src/view.rs`: `Screen` renders a `ViewModel` and nothing else. The session picker
  is a `dioxus-primitives` `RadioGroup`.
- `src/desktop.rs`: wires `tend-client` to signals, plus the self-check.
- `src/fixture.rs`: the `web` build renders the `tend-wire` fixtures. It exists only
  for WebKit component tests.

The socket is required (`--socket <path>`, or `TEND_APP_SOCKET`, read only in `main`).
There is no default, so the app can never reach the installed app's daemon.

## Run against an isolated daemon

From the worktree root (`WT`). Everything stays under `.cache/dioxus-poc/`.

```sh
WT=$PWD; R=$WT/.cache/dioxus-poc
mkdir -p "$R/stations/chats" "$R/home" "$R/gcloud" "$R/unused" && mkdir -m 700 -p "$R/state" && chmod 700 "$R/state"
```

`$R/stations/chats/tend.station.ts` is the fake-pi station that
`crates/tend-client/tests/isolated_daemon.rs` writes. Run that test once, or copy the
station from it.

1. Start the daemon (terminal 1). The relay is pointed at a dead port, so nothing
   leaves the machine:

   ```sh
   nix develop --command env HOME="$R/home" CLOUDSDK_CONFIG="$R/gcloud" TEND_RELAY_URL=ws://127.0.0.1:9 \
     bun apps/daemon/src/bootstrap/sidecar-entry.ts \
     --socket-path "$R/state/tend.sock" --stations-directory "$R/stations" \
     --linux-runtime-path "$R/unused/linux-runtime.gz" \
     --linux-daemon-bundle-path "$R/unused/linux-daemon.mjs" \
     --linux-artifact-descriptor-path "$R/unused/linux-artifact.json"
   ```

2. Seed a session: two turns with fake-pi, then a board with seven shapes, one of
   them an html page. It prints the session id.

   ```sh
   nix develop --command cargo run --manifest-path dioxus/Cargo.toml -p tend-app --features desktop \
     --example seed -- --socket "$R/state/tend.sock"
   ```

3. Open the app, or self-check it. The self-check waits up to N seconds for a board
   and two turns, counts what the page rendered, prints it and exits. It exits 0 only
   when it found sessions, shapes and turns.

   ```sh
   nix develop --command cargo run --manifest-path dioxus/Cargo.toml -p tend-app --features desktop -- \
     --socket "$R/state/tend.sock" [--session <id>] [--self-check 15]
   ```

4. Stop the daemon: `kill -TERM "$(sed 's/.*"pid":\([0-9]*\).*/\1/' "$R/state/tend.sock.lock")"`.
   It logs `Tend daemon exiting 0.` and removes the socket and lock.

## Tests

```sh
nix develop --command cargo test --manifest-path dioxus/Cargo.toml -p tend-app
nix develop --command cargo check --manifest-path dioxus/Cargo.toml -p tend-app --features web --target wasm32-unknown-unknown
```
