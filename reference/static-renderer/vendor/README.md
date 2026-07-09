# Vendored browser-terminal assets

These files are **committed on purpose** (they are not build artifacts). The
Islands app is no-build — `src-tauri/tauri.conf.json` sets
`frontendDist: "../app"` with `withGlobalTauri`, and `app/index.html` loads
these files directly. A clean checkout **must** contain them, or
`window.Terminal` is `undefined`, `ensureTerminal()` returns `undefined`, and the
focused-session terminal silently fails to initialize.

The minified files carry no visible version string, so the pinned versions are
recorded here for traceable upgrades:

| File           | Package            | Version | Source |
|----------------|--------------------|---------|--------|
| `xterm.js`     | `@xterm/xterm`     | 5.5.0   | https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/lib/xterm.js |
| `xterm.css`    | `@xterm/xterm`     | 5.5.0   | https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/css/xterm.css |
| `addon-fit.js` | `@xterm/addon-fit` | 0.10.0  | https://cdn.jsdelivr.net/npm/@xterm/addon-fit@0.10.0/lib/addon-fit.js |

To upgrade: re-download the pinned files from jsdelivr at the new version, strip
the trailing `//# sourceMappingURL=` comment (no source maps are vendored), and
update this table.
