# Tend landing page

The landing page, practice garden and docs are public static files. They
require no password or session cookie. Vercel protects preview deployments
separately.

## Verification

```sh
bun test
```

The site expects `apps/site` as its Vercel project root. Check a protected
preview before pointing a domain at a build. After deploying, open the
homepage and docs in a signed-out browser and answer Fern in the practice
garden. Keep download links off the site until signed builds are available.

## Agent reference

The [reference build](docs/reference.ts) uses the same shipped registry as
`bun run guidance`. It writes the site to `apps/site/dist/`. Run it from
the repository root after building the scenes.

```sh
bun apps/site/docs/reference.ts
```

The docs index, role table, toolkit list, glossary, `llms.txt` and
`library.json` come from that registry and the words behind `garden.about`.
The skill links serve the original `SKILL.md` files. Change a definition
at its source. Personal roles, live settings and garden data stay local.

## Scenes

The first board is an interactive practice garden. The scenes build writes
`scenes/garden.js` for the landing page. It draws the app's sprites, runs
Fern's question through the same answer handler and in-memory scene as
the tour, and opens the real board's comments. No click reaches a daemon.

The full app scenes below it each use an iframe of
`scenes/index.html#<scene>`, which mounts the real `GardenApp` from
`apps/app/src` with a scripted fake client and fictional data. The scenes live
in `apps/app/scenes/` (one file per scene, `decide.ts` for "Press T. Land on
the decision."). A panel's iframe loads only when the panel comes near the
window.

`scenes/` is build output and is not in git. The deploy builds it:

```sh
cd ../.. && bun install --frozen-lockfile   # vercel.json installCommand
cd ../.. && bun run site:scenes && bun apps/site/docs/reference.ts
```

`bun run site:scenes` runs `vite build --config apps/app/scenes/vite.config.ts`
and writes `apps/site/scenes/`. The Vercel project needs "Include files outside
the root directory in the Build Step" switched on, because the build reads
`apps/app`, `packages` and the root `package.json`. A broken app build fails
the site deploy, so the page never shows an app that drifted from the code.

The page also takes the app's Geist and Caveat fonts from `scenes/fonts/`, so
the site holds no copy of them.

A scene that shows work still waiting on a ticket reads the page's `LANDED`
switch: the site passes the landed tickets as `?landed=PLUG-11,...`, and the
scene draws that slice only once its ticket is in the list.

To look at a scene while changing it, run `bun run dev:scenes 5300` from the
repository root and open `http://127.0.0.1:5300/#decide`. `?appearance=dark`
picks the look; inside the page, the site sends the look and a `T` press with
`postMessage`.
