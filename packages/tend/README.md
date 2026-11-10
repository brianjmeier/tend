# `tend` — the authoring surface

This package is what a station file imports: `defineStation`, `local` /
`ssh`, the shipped terminal adapters (`tend/terminals`), the agent programs
(`tend/agents`), the kit (`tend/kit`) and the test harness (`tend/testing`).
The daemon's build resolves the bare specifier here; there is no install step
and no published npm package.

## Stability

Tend is an alpha. The SDK is matched to the exact build that runs it: the app
carries its daemon, the daemon builds your station source with this package,
and a remote machine is provisioned with the same build identity. There is no
compatibility promise between builds — a station written against one alpha may
need edits for the next, and the reload gate names the field that changed. The
current surface is defined in [`src/index.ts`](src/index.ts) and its descriptor
[`catalogue`](src/catalogue.ts). The [architecture](../../docs/architecture.md#the-authoring-surface)
explains how the daemon hosts it.

## Refusing a caller

An action that refuses bad input throws `Refusal` (or a subclass of it): the caller hears its message unchanged, and the daemon logs `answered`, not an error the log watcher files. Station code that also reaches a browser bundle, or must load on an older Tend, declares its own `class Refusal extends Error { override readonly name = "Refusal" }`: the daemon reads the name too.

## Succeeding a removed station

`succeeds: ["old-id"]` names stations this one takes over once they are gone.
A session archived under a station that is no longer on the board can be
restored by any station that declares it succeeds that id; the session lands
in the restoring station, records where it came from in `movedFrom`, and the
old station's grants on it are revoked. While the old station is still on the
board, its sessions stay its own. Several stations may succeed one id: each
station's own code decides which of them restores a given session. Station
code that must load on an older Tend feature-detects the field with
`STATION_FIELDS`.

## A station's model price ceiling

`models: { maxInputPerMillion, defaults }` caps what a station's sessions may
run. `maxInputPerMillion` is USD per 1M input tokens, the unit of a catalog
row's `cost.input`; a model above it, or one whose row reports no price, is
refused wherever a model is picked for the station — its default, a
session's model, a spawn, a fallback rung — and the picker shows it disabled
with the reason. `defaults` lists the in-cap agent choices, each naming a
model, that a launch falls to when the stored choice is refused; a capped
station never falls through to the Tend-wide default. `prices` pins, keyed by
model value, `{ input, output }` USD per 1M tokens for declared defaults only;
the gate reads it when the catalog row carries no cost, and the catalog's
price wins when it does. A model from a subscription provider, and any model
on a home program (Claude Code, Codex), which runs only on a person's
sign-in, costs no per-token spend and passes the ceiling. Station code that must
load on an older Tend feature-detects the section with `STATION_MODELS_KEYS`.

```ts
models: {
  maxInputPerMillion: 0.5,
  defaults: [{ program: "pi", model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } }],
},
```
