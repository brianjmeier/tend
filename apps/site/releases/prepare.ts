// Local authoring only. Deployment serves finished files and never needs FFmpeg.
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { $ } from "bun";
import { releases } from "./notes";
import { releaseURL } from "./pages";

const invitation = "Read the full release notes on our website.";
const cardFrames = 210;
const address = (version: string) =>
  releaseURL(version).replace("https://", "");
export const clock = (seconds: number) =>
  new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23);

export const closingFrame = async (version: string) => {
  const font = async (name: string) => {
    const file = new URL(
      `../../app/public/fonts/${name}-latin.woff2`,
      import.meta.url,
    );
    return `url(data:font/woff2;base64,${Buffer.from(await Bun.file(file).arrayBuffer()).toString("base64")}) format("woff2")`;
  };
  const sprout = await Bun.file(
    new URL("../tendy/sprout.svg", import.meta.url),
  ).text();
  const tendy = Buffer.from(
    await Bun.file(
      new URL("../tendy/standing.png", import.meta.url),
    ).arrayBuffer(),
  ).toString("base64");
  return `<!doctype html>
<meta charset="utf-8">
<style>
  @font-face {font-family:Caveat;font-weight:400 700;src:${await font("caveat")}}
  @font-face {font-family:Geist;font-weight:400 700;src:${await font("geist")}}
  body {
    margin:0;overflow:hidden;height:100vh;display:grid;place-items:center;
    background:radial-gradient(ellipse at 50% 42%,#173427 0%,#101e18 67%,#0d1b15 100%);
  }
  body::before {
    content:"";position:absolute;inset:0;
    background:radial-gradient(circle,#3a5848 1.55px,transparent 2.1px) center / 38px 38px;
    mask-image:radial-gradient(ellipse 70% 82% at 50% 50%,transparent 23%,rgba(0,0,0,.71) 67%,rgba(0,0,0,.3));
  }
  main {position:relative;text-align:center;margin-top:-12px}
  .wordmark {transform:translateX(-20px);white-space:nowrap;font:600 236px/1 Caveat;color:#b6eacb}
  i {display:inline-block;position:relative;width:.64em;height:.85em;vertical-align:-.04em}
  svg {position:absolute;left:0;top:0;display:block;width:.78em;height:.85em;fill:currentColor}
  p {margin:48px 0 0;color:#eef6ec;font:510 57px/1.1 Geist;letter-spacing:.006em}
  aside {margin:68px auto 0; display:flex;justify-content:center;align-items:center;gap:35px}
  aside img {display:block;width:260px;height:auto}
  aside span {position:relative;display:block;max-width:530px;padding:24px 36px;color:#152d24;background:#fcfef5;border-radius:32px;font:600 44px/1.23 Geist;text-wrap:balance}
  aside span::after {content:"";position:absolute;left:100%;top:44%;border:16px solid transparent;border-left:27px solid #fcfef5}
</style>
<main><div aria-label="Tend" class="wordmark"><i>${sprout}</i>end</div>
<p>${Bun.escapeHTML(address(version))}</p>
<aside><span>${invitation}</span><img alt="Tendy" src="data:image/png;base64,${tendy}"></aside></main>`;
};

async function render(version: string, height: number) {
  const view = new Bun.WebView({ width: 2130, height });
  try {
    await view.navigate(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(await closingFrame(version)),
    );
    await view.evaluate(
      "Promise.all([document.fonts.ready, document.querySelector('img').decode()]).then(()=>new Promise(done=>requestAnimationFrame(()=>done(true))))",
    );
    return await view.screenshot({ format: "png" });
  } finally {
    view.close();
  }
}

const prepare = async (
  version: string,
  movie: string,
  captions: string,
  poster: number,
) => {
  const note = releases.find((r) => r.version === version);
  if (!note || !movie || !captions || !Number.isFinite(poster))
    throw Error(
      "Give a version in notes.ts, a silent H.264 tour, its captions and the poster time in seconds.",
    );
  const input = resolve(movie);
  const { streams } = await $`ffprobe -v error -show_streams -of json ${input}`
    .quiet()
    .json();
  const [video] = streams;
  if (
    streams.length !== 1 ||
    video.codec_name !== "h264" ||
    video.pix_fmt !== "yuv420p" ||
    video.avg_frame_rate !== "30/1" ||
    video.width < video.height ||
    !video.time_base.startsWith("1/")
  )
    throw Error("Export a silent landscape H.264 video at 30 fps in yuv420p.");
  const duration = Number(video.duration);
  if (
    !Number.isFinite(duration) ||
    poster < 0 ||
    poster >= duration ||
    note.sections.some(({ changes }) =>
      changes.some((s) => "at" in s && s.at >= duration),
    )
  )
    throw Error("Choose a poster and chapters inside the recording.");
  const folder = await mkdtemp(join(tmpdir(), "tend-tour-"));
  try {
    // Copy the original stream unmodified. Matching time bases keep the
    // closing frame and the transcript on the same clock as the recording.
    const run = $.cwd(folder);
    const size = video.width + "x" + video.height;
    const scale =
      "scale=" +
      video.width +
      ":" +
      video.height +
      ":flags=lanczos,format=yuv420p";
    await Bun.write(
      join(folder, "card.png"),
      await render(version, Math.round((2130 * video.height) / video.width)),
    );
    await run`ffmpeg -nostdin -v error -i card.png -vf ${scale} -frames:v 1 -f rawvideo still.yuv`;
    await run`ffmpeg -nostdin -v error -f rawvideo -video_size ${size} -pixel_format yuv420p -framerate 30 -i still.yuv -vf "setsar=1,loop=loop=${cardFrames - 1}:size=1:start=0,setpts=N/(30*TB),fade=t=in:st=0:d=0.8" -frames:v ${cardFrames} -c:v libx264 -preset veryfast -crf 16 -video_track_timescale ${video.time_base.slice(2)} card.mp4`;
    await copyFile(input, join(folder, "tour.mp4"));
    await Bun.write(
      join(folder, "sequence.txt"),
      "file tour.mp4\nfile card.mp4\n",
    );
    await run`ffmpeg -nostdin -v error -f concat -i sequence.txt -c copy -movflags +faststart -metadata title=${"Tend " + version + " " + note.stage} ready.mp4`;
    await run`ffmpeg -nostdin -v error -ss ${poster} -i tour.mp4 -frames:v 1 -q:v 2 ready.jpg`;
    await run`ffmpeg -nostdin -v error -i ${resolve(captions)} ready.vtt`;
    const track = Bun.file(join(folder, "ready.vtt"));
    await Bun.write(
      track,
      (await track.text()).trimEnd() +
        `\n\n${clock(duration + 0.8)} --> ${clock(duration + cardFrames / 30)}\n${invitation}\n${address(version)}\n`,
    );
    const out = join(import.meta.dir, "media");
    await mkdir(out, { recursive: true });
    for (const extension of ["mp4", "vtt", "jpg"])
      await copyFile(
        join(folder, "ready." + extension),
        join(out, version + "." + extension),
      );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
if (import.meta.main) {
  const [version, movie, captions, poster] = process.argv.slice(2);
  await prepare(version!, movie!, captions!, Number(poster));
}
