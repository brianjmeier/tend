# The Starter

A context you can read in one sitting and finish in fifteen minutes.

One button a person presses, one tool the context's own sessions can call, and
both open the same plain login shell. Nothing here is clever and nothing here is
privileged — it is the shape every other context in this directory is a longer
version of.

## What's here

| file | what it is |
|---|---|
| `tend.context.ts` | the whole context: one command, one button, one launch |
| `tend.context.test.ts` | what it promises, including that this directory loads |
| `README.md` | this |

## Installing it

Copy the directory into `~/.config/tend/contexts/`, rename the context id and
title, and restart nothing — the daemon reloads a changed context on its own.

```sh
cp -R examples/contexts/starter ~/.config/tend/contexts/my-context
```

Copying is the install. There is no scaffold command and there will not be one:
a generator has to guess at the thing you were about to decide, and a directory
you edit does not.

Then, once, so your editor knows what `tend` is:

```sh
bun run install-context-types
```

That writes a `tsconfig.json` and a types-only `node_modules/` beside your
contexts directory — see `scripts/install-context-types.ts`. Tend never reads
either one; discovery only ever looks inside `contexts/`.

## What to change first

- **The id and the title.** The id is the context's identity over time and must
  not be derived from the directory name — rename the directory later and the
  context is still the same context.
- **The launch.** `/usr/bin/env bash -l` is a placeholder for whatever you
  actually run. A login shell is used rather than `bash` alone so the session
  inherits the PATH your profile sets.
- **The command.** Its id becomes the name of a tool inside this context's
  sessions, its description is what an agent reads to decide whether to call it,
  and its input schema is the only thing standing between that agent and your
  code. Keep it bounded.

## Where the shared plumbing goes

Launch code that more than one context needs lives one level up, in
`~/.config/tend/profiles/`, and a context reaches it by ordinary relative
import:

```ts
import { buildLaunch } from "../../profiles/my-profile/launch"
```

`examples/contexts/reviewers` does exactly this against
`examples/profiles/pi-personal-subscription`. The alternative is to copy the
file into your context directory and owe nothing to anything.

Both are fine and neither is a mechanism: there is no registry, no manifest and
no install step. A profile is a directory of your own code that happens to sit
where two contexts can both see it.

## When the context has to watch something

The moment your context polls anything — a queue, an API, a file — reach for
`supervisedLoop` from `tend` rather than writing the loop yourself:

```ts
toolkit.run(
  supervisedLoop(pollSomething, {
    interval: "30 seconds",
    report: ({ consecutiveFailures }) =>
      toolkit.setPresentation({ status: statusFor(consecutiveFailures) }),
  }),
  { label: "poll something" },
)
```

The tempting shape is `poll.pipe(Effect.catchAll(() => Effect.void),
Effect.repeat(spaced))`, and it is the wrong one. It survives every failure by
hiding it, so the region goes on saying "Watching" a week after the token
expired. `supervisedLoop` counts consecutive failures, backs off, reports the
health only when it changes, and lets a real defect through to kill the run —
where `label` puts a name in front of the error's own first line on the region.

`examples/contexts/pr-babysitters` is the shortest working watcher to read;
`pr-fleet` and `pr-medics` are the same shape with more to say.

## What this deliberately doesn't show

A companion, a board, an intake panel, a session-create handler, remote homes.
Every one of them is worth having when you need it, and none of them is worth
carrying into a context that opens a shell. The other directories beside this
one are where they live:

| you want | read |
|---|---|
| a second agent that keeps a surface | `board-agent` |
| questions asked at the door on a move | `reviewers` |
| a workspace provisioned per session | `workers` |
| a watcher with a status people believe | `pr-babysitters` |
| a drawn line paired with a button | `workers` |
