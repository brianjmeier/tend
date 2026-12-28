ID: PHONE-1
Status: done
Landed: 6e0d7f8013
Type: feature
Created: 2026-12-25
Project: phone
Reports: 00c5163a17b52d2f320c2f6de16178d54cda472b5d2d6a209694d5e099d7bdc4, 7279b23ee7a2e929f0315d20bb8078fd75c34cdbab7b6d90760cb3d99fb49597, aa3325d4ab548872a0f2700c3e5f7d217feec8c5a38a05032e1f54ba0afccf25, 837da3953badf825dc2343c7d50743e2175135ea880f4ecc146fc5c8446a0983, 06d299394f1f2a56193ff439f34bf42c559234cacdf45ff8c3d6d8c5c266eca6

# Tend shows one screen at a time on a phone

**Why**: A phone draws the desktop's arrangement made small: a chat card
floating over a board to zoom. Dragging the card flips it between two forms,
a question lies over the conversation with no edge between them, the board
is a narrow column of tiny type, and the top bar can grow to seven lines.

**What**:

- One screen at a time, each scrolling as one piece, and one rule that
  decides when a screen is a phone's.
- A question opens on its own sheet. A board is a column of cards at full
  width, without zoom.
- A drag keeps the form it began with and settles when the finger lifts.
- What a phone opens on is still open: four ways to start are being tried.

**How to verify**:

- Drag the chat a little for ten seconds: its form changes at most once,
  when the finger lifts.
- Every text on a garden's board reads at the system's own size, and nothing
  is cut by another text.
