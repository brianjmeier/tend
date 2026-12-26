/* global STEP, tendKept */
const ON = { board: { kind: "tendy", tendy: "t-otter" }, region: "canvas" };
const BODY = {
  kind: "scripted",
  html: "<p>Spinning</p><script>for (;;) {}</script>",
  presses: [],
  tells: false,
};

const reported = (body) =>
  window.__TAURI_INTERNALS__.invoke("daemon_call", {
    name: "kept.report",
    body: JSON.stringify(body),
  });

const opened = () =>
  tendKept.notesAtStartup(window, () => tendKept.openedNotes(indexedDB));

const started = (kept) =>
  tendKept
    .durableStartNotes(kept, localStorage)
    .start(window, ON, tendKept.markOf(BODY));

const froze = async () => {
  const written = await started(await opened()).starting();
  if (written.kind === "refused")
    return reported({ phase: "failed", why: written.why });
  void reported({ phase: "written", written: written.kind });
  const framing = tendKept.scriptedFraming(
    BODY.html,
    tendKept.windowNonce(document),
    new DOMParser(),
    "light",
    "",
  );
  const frame = document.createElement("iframe");
  frame.sandbox = framing.sandbox;
  frame.srcdoc = framing.srcdoc;
  document.body.append(frame);
};

const read = async () => {
  const kept = await opened();
  if (kept.kind === "refused")
    return reported({ phase: "failed", why: kept.why });
  return reported({
    phase: "read",
    stopped: started(kept).stoppedLastTime(),
    keys: [...kept.base.held.keys(), ...Object.keys(localStorage)],
  });
};

const run = STEP === "freeze" ? froze : read;

run().catch((error) => reported({ phase: "failed", why: String(error) }));
