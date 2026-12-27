# Tend landing page

The landing page, releases, blog and docs are public static files. They require no password
or session cookie. Vercel protects preview deployments separately.

## Deploying

Merging to `main` deploys the site to tend.brianmeier.dev. There is no manual
step. The Vercel project `tend` is connected to `brianjmeier/tend` with
production branch `main` and root directory `apps/site`, and it builds with
the commands in `vercel.json`. Every push to `main` rebuilds the site, because
the build reads the app, packages, toolkits and tooling as well as this folder.
Each pull request gets a protected preview, linked from the pull request.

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

The docs index, role table, toolkit list, glossary, `llms.txt` and
`library.json` come from that registry and the words behind `garden.about`.
The skill links serve the original `SKILL.md` files. Change a definition
at its source. Personal roles, live settings and garden data stay local.

## Release notes

Each version has a permanent page, for example
[0.1.0](https://tend.brianmeier.dev/releases/0.1.0). The homepage and
docs link to [all releases](https://tend.brianmeier.dev/releases/).
A written release can go live on its own. To add one, work in
`apps/site/releases/`.

1. Add an entry at the top of `notes.ts`. Give it a unique three-part
   `version` without a leading v, a `stage` of Alpha, Beta or Stable,
   a title and a summary. Keep older entries in place.
2. Put a screenshot in `media/<version>.jpg`, describe it in `cover`
   and set `tour` to false. The same image appears in the index.
3. Group changes by category in `sections`. Each category has a stable
   lowercase `id` for its link, a `title`, a short `summary` and a list of
   `changes`. For each change, give a title and paragraphs explaining the
   problem and what people can do now. An optional `source` carries a
   label and a repository path such as `pull/501` or `blob/<commit>/<file>`.
4. When a video is ready, add its MP4, JPG and English VTT files as
   described below. Set `tour` to true. For each change demonstrated,
   set `at` to the elapsed whole seconds where that moment starts.
   Review every frame and caption for private information.
5. From the repository root run `bun test ./apps/site`, then
   `bun run build:scenes && bun apps/site/docs/reference.ts`.
   Serve `apps/site/dist/` with a static server that handles directory
   indexes. Check the index, clean version URL and category links on
   a phone and wide screen. For a tour also check captions and chapters.

The build writes `releases/index.html` and
`releases/<version>/index.html` in `dist/`. Do not hand-edit them.
It copies only the declared media for listed versions. Source scripts,
working recordings and unlisted media stay out of the deployed pages.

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

A `measurement` draws before and after times in milliseconds on one
scale. Describe the tested workload and link to its evidence. Use a
`flow` to show a sequence of decisions and an optional `stop` to explain
where it can end early.

Use a `timeline` to show what happened to one or more commits before and
after a change. Each lane has a label and up to three moments. Mark the
moment that went `wrong`, and the one that is now `right`. To end a change
with a link to its blog post, set `post` to a label and the post's slug.

### Finish a tour with Tendy

Open with Tendy alone. Bring in the real screens as Tendy names the
changes the tour will cover. Give each change a reason to matter
before showing the action and the result. Walk through one task in a disposable
garden. Show the person’s request and give the result room to breathe.
Explain the engineering behind the changes with a concrete example.
Verify the script against the commits in this version. State what a test
measured and distinguish a simulated workload from a live deployment.
Let Tendy point at one feature at a time. Use short, timed captions for
the same words, and leave a beat after the farewell. Use a silent,
30 fps H.264 recording with a 2130 × 1050 frame.

Once the entry is in `notes.ts`, run the following from the repository
root on a Mac with Bun, FFmpeg and ffprobe. Give it the version, the
finished tour before the closing frame, an SRT or VTT file and the
poster time in seconds.

```sh
bun apps/site/releases/prepare.ts 0.1.0 ./tour.mp4 ./tour.srt 109.45
```

This writes or replaces the three files for that version in
`apps/site/releases/media/`. It copies the original video stream, adds
a seven-second closing frame where Tendy points to the version’s page,
adds the same address to the captions and extracts the poster. Play the
join and the ending before committing. The site build uses the finished
files and needs no media tools.

## Blog

[The blog](https://tend.brianmeier.dev/blog/) uses the same page frame and
styles as the releases. To add a post, copy
`blog/when-a-pull-request-goes-back.ts` and export a `slug`, a `date`, a
`title`, a `summary` and a `body` of HTML. Put it first in `posts` in
`blog/pages.ts`. The slug is the post's permanent address. The `timeline`
from `releases/visuals.ts` draws commits before and after a change. Link to
code by commit so the link keeps matching the words. A release note opens
a post with `post`, which takes a label and the slug.

## The front page

`index.html` is one board in plain HTML, CSS and one inline script. It tells
a single feature from Moss’s question to the message that ships it, on a
loop that starts by itself. Scrolling pins the board and Tendy explains
dependencies, roles, toolkits, listeners, MCP servers, the board and gardens
on that same example.
Nothing on it reaches a daemon, and every name and number is sample data.
The downloads sit outside the story: one button under the greeting, a
header link, and a still "Want to tend with me?" card after the last
section. Its QR code is drawn at build time and opens `phone/`. On phones and
tablets the matching download leads. The iPhone and iPad link opens the App
Store. Android visitors to `phone/` get the APK from the latest GitHub release.
A press on a download turns Tendy into one of its emojis before the link goes;
`docs/tendy-emojis.md` at the repository root says how.

The board is drawn by the page, not by the app's own components, so it can
drift from the app. When the app's look or words change, change the page too.

Tendy and the small Tendies are single pictures in `tendy/`, cut from the
app's sprite sheets: `standing.png` is one cell at 240 by 256, and each
`mini-<colour>.png` is the first cell at 90 by 96.

The header's theme button comes from `theme-toggle.js`, which the docs share,
so a chosen look carries between the front page and the docs.

## Scenes

The pages take the app's Geist and Caveat fonts from `scenes/fonts/`, so the
site holds no copy of them. `scenes/` is build output and is not in git. The
deploy builds it:

```sh
cd ../.. && bun install --frozen-lockfile   # vercel.json installCommand
cd ../.. && bun run build:scenes && bun apps/site/docs/reference.ts
```

`bun run build:scenes` runs `vite build --config apps/app/scenes/vite.config.ts`
and writes `apps/site/scenes/`. The Vercel project has "Include files outside
the root directory in the Build Step" switched on, because the build reads
`apps/app`, `packages` and the root `package.json`.

The same build still writes the app scenes in `apps/app/scenes/` (the practice
garden and one file per scene). The front page and the docs no longer show
them; the repository README still links to `scenes/index.html#decide`.

To look at the site as it deploys, run the two build commands above from the
repository root and serve `apps/site/dist/`.
