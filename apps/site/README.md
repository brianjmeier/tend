# Tend landing page

The landing page and docs are public static files. They require no password
or session cookie.

## Deploying

Merging to `main` deploys the site to tend.brianmeier.dev. There is no manual
step. The Vercel project `tend` is connected to `brianjmeier/tend` with
production branch `main` and root directory `apps/site`, and it builds with
the commands in `vercel.json`. Every push to `main` rebuilds the site, because
the build reads the app, packages, toolkits and tooling as well as this folder.
CI builds the site for every change on its way to `main`.

Only `main` deploys, as Vercel allows 100 deployments a day and most branches
never touch the site. To look at a change before it lands, build it and serve
`apps/site/dist/` (see [Scenes](#scenes)). A branch that needs a protected
preview on Vercel adds `"<its exact name>": true` beside `main` in
`vercel.json`. CI fails until that line is gone.

The App Store and Google Play listings link to `docs/privacy.html`,
`docs/support.html` and `phone/review.mp4`. If a production build fails,
the last good one keeps serving them. Check the deployment on the merged
commit.

## Verification

```sh
bun test
```

After a deploy, open the homepage and docs in a signed-out browser and watch
the story on the front page play through once. Keep download links off the
site until signed builds are available.

## Agent reference

The [reference build](docs/reference.ts) uses the same shipped registry as
`bun run guidance`. It writes the site to `apps/site/dist/`. Run it from
the repository root after building the scenes.

```sh
bun apps/site/docs/reference.ts
```

The skill list, role table, toolkit list, glossary, `llms.txt` and
`library.json` come from that registry and the words behind `garden.about`.
The skill links serve the original `SKILL.md` files. Change a definition
at its source. Personal roles, live settings and garden data stay local.

## The front page

`index.html` is one board in plain HTML, CSS and one inline script. It tells
a single feature from Moss’s question to the message that ships it, on a
loop that starts by itself. Scrolling pins the board and Tendy explains
dependencies, roles, toolkits, listeners, MCP servers, the board and gardens
on that same example.
Nothing on it reaches a daemon, and every name and number is sample data.
The download for the visitor’s platform appears below the heading, in the
desktop header and in a download card after the last section. Its QR code
is drawn at build time and opens `phone/`. The iPhone and iPad link opens
the App Store. Android visitors to `phone/` get the APK from the latest
GitHub release.

The board is drawn by the page, not by the app's own components, so it can
drift from the app. When the app's look or words change, change the page too.

Tendy and the small Tendies are single pictures in `tendy/`, cut from the
app's sprite sheets: `standing.png` is one cell at 240 by 256, and each
`mini-<colour>.png` is the first cell at 90 by 96.

The front page, docs and phone page share fonts, colors and controls in
`site.css`. The `site.js` script selects a platform and remembers the chosen
theme across all three.

## Scenes

The pages take the app's Geist and Caveat fonts from `scenes/fonts/`, so the
site holds no copy of them. `scenes/` is build output and is not in git. The
deploy builds it:

```sh
cd ../.. && bun install --frozen-lockfile   # vercel.json installCommand
cd ../.. && bun run build:site              # vercel.json buildCommand
```

`bun run build:site` runs `bun run build:scenes` and then writes the reference
pages and `apps/site/dist/`.

`bun run build:scenes` runs `vite build --config apps/app/scenes/vite.config.ts`
and writes `apps/site/scenes/`. The Vercel project has "Include files outside
the root directory in the Build Step" switched on, because the build reads
`apps/app`, `packages` and the root `package.json`.

The same build still writes the app scenes in `apps/app/scenes/` (the practice
garden and one file per scene). The front page and the docs no longer show
them; the repository README still links to `scenes/index.html#decide`.

To look at the site as it deploys, run `bun run build:site` in the
repository root and serve `apps/site/dist/`.
