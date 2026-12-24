ID: SET-2
Status: landed
Landed: ed6a7dce6
Type: bug
Created: 2026-12-24
Project: settings
Reports: 6637c57851cbcfbb5237d2a1c14e3c0026fe80b594721fa0b5e1a3abe419676a, a57bd4130f4b16dd5a384004dd4340f8b8839ccc196205a448a9bbc99d97935c, 5be4595c835f1ac8228c0426191495b23d004027220a123fce41d0511e9d1d9a, 6c55f93dc5e78b704c27aea63809926ee7400005399976a3affefab4ed8336fe

# A Tendy hands the person one MCP server's sign-in, as it does a program's

**Why**: Signing in to a command-line program and signing in to an MCP server
are one job done two ways. `secrets.signIn` lets a Tendy raise a card with the
program's sign-in link and a hidden paste field, and tells it when the sign-in
finishes, is refused or expires (`apps/daemon/src/secrets/sign-in.ts`). An MCP
server's sign-in can be begun only by the app (`mcpProxy.signIn.begin`), from
a row inside the whole Machines section of Settings. A Tendy whose person had
just saved a new server could only send them to Settings, or draw every
machine's settings on its board. The person found the row hard to find, had to
press Sign in themselves, and the Tendy learned the sign-in was done only
because the person answered a second question.

**What**:

- One sign-in path for programs and MCP servers: a Tendy asks for one
  server's sign-in by machine and server, and the person gets a card holding
  only its link, its paste field and its state.
- The Tendy that asked gets a letter when the sign-in finishes, is refused or
  expires, with the error's words.
- When the person has asked for it, Tend's app opens the server's sign-in
  page in their browser, with the paste field ready.
- The person still does the signing in; the Tendy never sees the code.

**How to verify**:

- A Tendy asks for a signed-out server's sign-in: one card appears with its
  link and paste field, and nothing else of Settings.
- Finishing, refusing and letting it expire each send the asking Tendy one
  letter.
- A program's sign-in through `secrets.signIn` works as before.
