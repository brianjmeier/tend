# Tend landing page

The landing page, releases and docs are public static files. They require no
password or session cookie.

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

## Release notes

Each version has a permanent page, for example
[0.1.0](https://tend.brianmeier.dev/releases/0.1.0). The homepage and
docs link to [all releases](https://tend.brianmeier.dev/releases/).
To add one, work in `apps/site/releases/`.

1. Add an entry at the top of `notes.ts`. Give it a unique three-part
   `version` without a leading v, a `stage` of Alpha, Beta or Stable,
   a title and a summary. Keep older entries in place.
2. Put a screenshot in `media/<version>.jpg` and describe it in `cover`.
   The same image appears in the index. Until the version is out, let `soon`
   say what the download still gives. The page, the index and the link
   preview show it. On release day, delete that one line.
   `note` is one plain sentence under the summary, if a release needs it.
3. Group changes by category in `sections`. Each category has a stable
   lowercase `id` for its link, a `title`, a short `summary` and a list of
   `changes`. For each change, give a title and paragraphs explaining the
   problem and what people can do now. Each of the optional `sources`
   has a label and a repository path such as `pull/501` or
   `blob/<commit>/<file>`.
4. From the repository root run `bun test ./apps/site`, then
   `bun run build:scenes && bun apps/site/docs/reference.ts`.
   Serve `apps/site/dist/` with a static server that handles directory
   indexes. Check the index, clean version URL and category links on
   a phone and wide screen. Check every picture for private information.

The build writes `releases/index.html` and
`releases/<version>/index.html` in `dist/`. Do not hand-edit them.
It copies only the declared media for listed versions. Source scripts
and unlisted media stay out of the deployed pages.

### Illustrate a change

Add a `comparison` to the change for paired screenshots. Give it two
version labels and one or more pairs. Use the same sample data in both
versions. Capture the actual screens in a disposable profile. Keep
screenshots at their native size and record the pixel dimensions with
each caption so the browser can reserve space before loading the image.
For each pair, put `<key>-before.webp` and `<key>-after.webp` under
`media/<version>/`. Keys are unique within the release. Several pairs
give readers a choice of views. Phone and desktop pairs can sit together.

Use `screens` for two or more captioned screenshots that follow one task
from start to finish. Each needs its own `<key>.webp` and a short label.
With a wide one among them, such as one card on a computer and on a phone,
they stand below each other without numbers.

Use `clips` for a few silent seconds of something that moves. Each needs a
`<key>.webp` to stand still on and a `<key>.mp4` of the same size. It plays
once when the page rests on it, and again on a press. With reduced motion it
waits for the press. Let the last frame be one that can stay.

Each of a change’s `measurements` draws a before and an after time on
its own scale, in milliseconds or seconds. Group related ones in one
change. Describe the tested workload and link to its evidence. Use a
`flow` to show a sequence of decisions and an optional `stop` to explain
where it can end early.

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
