# Board fullscreen proof

Drag the sheet divider to the right edge (wide panes) or bottom edge (stacked panes) to hide chat. On phones, drag the drawer handle down. A quiet chevron attached to the right edge (accessible name: Show chat) restores the prior split or drawer state. The board fills its session pane; the app navigation remains available.

The existing sheet-share preference stores the collapsed state as 1. Chat stays mounted while hidden, retaining its draft and transcript. The phone tool strip moves down into the space previously reserved for the drawer. The divider has a wider invisible hit target, and the phone handle is 44px tall. Keyboard users can press End on the divider or phone handle to hide chat, then Enter on Show chat to restore it.

The portrait tablet sidebar toggle now belongs to the top tab strip beside the back/forward controls, with no floating button or unused title inset.

## Verification

- `bun test packages/renderer/ packages/kit/`: 1,002 pass, 0 fail.
- `bun run check-types:ui`: pass, no emit.
- `bun run check-deps`: pass, 328 source modules.
- `git diff --check`: pass.
- `node tooling/visual/board-fullscreen.mjs`: eight viewport/appearance cases pass. Real browser mouse/touch input verifies collapse, full pane geometry, retained chat DOM, previous split restoration, no horizontal page overflow, keyboard focus recovery, and phone toolbar clearance.

The screenshots below come from Chromium's isolated fixture app, using `shell` / `shell-dark` fixtures and browser touch emulation. They are not native device or live-worker captures. No build, install, daemon, or installed configuration was used. Dependencies were copied into this worktree from the existing checkout.

To reproduce, run the development server with an unused daemon socket, then run the capture script:

```sh
TEND_LIVE_SOCKET=/tmp/tend-board-preview-unused.sock bun run dev --host 127.0.0.1 --port 5187 --strictPort
node tooling/visual/board-fullscreen.mjs http://127.0.0.1:5187 /tmp/tend-board-fullscreen
```

## Screenshots

### Desktop · 1440 × 1000

| Appearance | Split | Fullscreen | Restored |
| --- | --- | --- | --- |
| Light | ![desktop light split](screenshots/desktop-light-split.png) | ![desktop light fullscreen](screenshots/desktop-light-fullscreen.png) | ![desktop light restored](screenshots/desktop-light-restored.png) |
| Dark | ![desktop dark split](screenshots/desktop-dark-split.png) | ![desktop dark fullscreen](screenshots/desktop-dark-fullscreen.png) | ![desktop dark restored](screenshots/desktop-dark-restored.png) |

### Tablet-Landscape · 1194 × 834

| Appearance | Split | Fullscreen | Restored |
| --- | --- | --- | --- |
| Light | ![tablet-landscape light split](screenshots/tablet-landscape-light-split.png) | ![tablet-landscape light fullscreen](screenshots/tablet-landscape-light-fullscreen.png) | ![tablet-landscape light restored](screenshots/tablet-landscape-light-restored.png) |
| Dark | ![tablet-landscape dark split](screenshots/tablet-landscape-dark-split.png) | ![tablet-landscape dark fullscreen](screenshots/tablet-landscape-dark-fullscreen.png) | ![tablet-landscape dark restored](screenshots/tablet-landscape-dark-restored.png) |

### Tablet-Portrait · 834 × 1194

| Appearance | Split | Fullscreen | Restored |
| --- | --- | --- | --- |
| Light | ![tablet-portrait light split](screenshots/tablet-portrait-light-split.png) | ![tablet-portrait light fullscreen](screenshots/tablet-portrait-light-fullscreen.png) | ![tablet-portrait light restored](screenshots/tablet-portrait-light-restored.png) |
| Dark | ![tablet-portrait dark split](screenshots/tablet-portrait-dark-split.png) | ![tablet-portrait dark fullscreen](screenshots/tablet-portrait-dark-fullscreen.png) | ![tablet-portrait dark restored](screenshots/tablet-portrait-dark-restored.png) |

### Phone · 390 × 844

| Appearance | Split | Fullscreen | Restored |
| --- | --- | --- | --- |
| Light | ![phone light split](screenshots/phone-light-split.png) | ![phone light fullscreen](screenshots/phone-light-fullscreen.png) | ![phone light restored](screenshots/phone-light-restored.png) |
| Dark | ![phone dark split](screenshots/phone-dark-split.png) | ![phone dark fullscreen](screenshots/phone-dark-fullscreen.png) | ![phone dark restored](screenshots/phone-dark-restored.png) |

Open questions: none. Native builds and device testing remain outside the requested run-only scope.

## Tablet sidebar

| Light | Dark |
| --- | --- |
| ![Tablet sidebar light](screenshots/tablet-portrait-light-sidebar-open.png) | ![Tablet sidebar dark](screenshots/tablet-portrait-dark-sidebar-open.png) |
