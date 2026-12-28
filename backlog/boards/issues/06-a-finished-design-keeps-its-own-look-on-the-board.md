ID: BOARD-6
Status: done
Landed: 6d42a042b3
Type: feature
Created: 2026-12-24
Project: boards
Reports: 0e30be2638ad78f9ac5c24188fcd100ef35f10548f75f7801c794dfff3321531

# A finished design keeps its own look on the board

**Why**: A person asked for a clickable, high-fidelity design of a product's
screens in that product's own colours, type and logo. A board page refuses
written-out colours, loads no fonts and holds 131,072 characters
(`packages/protocol/src/page-check.ts`), so the Tendy built a file of about
2 MB, served it on a local port and had another Tendy open a tunnel. The
board got still pictures. Nobody could click through it or comment on it in
the garden.

**What**:

- A page kind for a finished design: sealed like a scripted page, with its
  own colours and fonts, and room for a design of about 2 MB.
- People click through it and comment on it in the garden, with no port,
  tunnel or file path.
- It stays sealed: no network, and nothing on it can pass for Tend's own
  screens or cards.

**How to verify**:

- A design with its own colours, fonts and pictures of about 2 MB shows on
  the board as it was made, and its links and buttons work inside it.
- It reaches nothing outside the page.
- It is clearly a design inside a frame, never mistaken for Tend's own UI.

**Done**: the person chose no new page kind: `board.page` takes
`{ kind: "file", file, width, height }`, one `.html` file in the Tendy's own
folder, its scripts running, in its own look, laid out in the window it was
made for. Tend keeps a copy by its SHA-256 outside the state document
(`apps/daemon/src/draws/files.ts`) and serves it with `boards.pageFile` in
pieces of 128 KiB, so links and the phone carry it once per change. The frame
has the scripted page's sandbox and seal plus `data:` fonts, no `tend` object,
and sits on a mat under its file's name. On the phone and iPad it shows without its scripts.
One limit stays: a file is read whole into the daemon's memory, so it holds at
most 8 MiB.
