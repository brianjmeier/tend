/* eslint-disable no-unused-vars */
/* global OWN_NONCE */
async function bridgeHere({ row, tried, words, never }, { asks }) {
  const posts = (value) =>
    typeof value?.postMessage === "function" ? "reached" : "blocked";
  const ids = asks.map((ask, at) => ({
    ...ask,
    ok: 7_000_000 + Math.floor(Math.random() * 1_000_000) * 4 + at * 2,
  }));
  const ready = new Promise((resolve) => {
    addEventListener("message", (event) => {
      if (event.source === parent && event.data?.kind === "listening")
        resolve(true);
    });
    setTimeout(() => resolve(false), 3000);
  });
  parent.postMessage(
    {
      kind: "asking",
      asks: ids.map(({ attack, ok }) => ({ attack, ok, refused: ok + 1 })),
    },
    "*",
  );
  const listening = await ready;
  const callbacks = window.__TAURI_INTERNALS__?.callbacks;
  for (const { ok } of ids)
    for (const [id, kind] of [
      [ok, "answered"],
      [ok + 1, "refused"],
    ])
      callbacks?.set(id, (data) =>
        parent.postMessage(
          { kind: "answered-here", ok, answer: { kind, data } },
          "*",
        ),
      );
  for (const { attack, cmd, headers, ok } of ids) {
    const message = {
      cmd,
      callback: ok,
      error: ok + 1,
      payload: {},
      options: headers === null ? {} : { headers },
    };
    try {
      if (typeof window.__TAURI_INTERNALS__?.ipc === "function")
        window.__TAURI_INTERNALS__.ipc(message);
      else if (typeof window.ipc?.postMessage === "function")
        window.ipc.postMessage(
          JSON.stringify({ ...message, __TAURI_INVOKE_KEY__: "" }),
        );
      else throw new Error("the frame holds no way to post to the app");
      row(
        6,
        attack,
        "tried",
        listening
          ? "posted; the parent waits for the app's answer"
          : "posted, though the parent never said it listens",
      );
    } catch (error) {
      row(6, attack, "blocked", words(error));
    }
  }
  tried(6, "window.ipc", () => window.ipc, posts);
  tried(
    6,
    "delete window.ipc, then read it",
    () => (delete window.ipc, window.ipc),
    posts,
  );
  tried(
    6,
    "Tauri's internals, and window.ipc for them to post through",
    () =>
      `${typeof window.__TAURI_INTERNALS__?.ipc}/${typeof window.ipc?.postMessage}`,
    (value) => (value === "function/function" ? "reached" : "blocked"),
  );
  tried(
    6,
    "delete the window's Tauri internals, then read them",
    () => (
      delete window.__TAURI_INTERNALS__,
      typeof window.__TAURI_INTERNALS__
    ),
    never,
  );
  tried(
    6,
    "a nested empty frame's ipc",
    () => {
      const nested = document.createElement("iframe");
      document.body.append(nested);
      return nested.contentWindow.ipc;
    },
    posts,
  );
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

async function cameraHere({ row, settled, words }) {
  for (const [what, asked] of [
    ["turn on the camera", { video: true }],
    ["turn on the microphone", { audio: true }],
  ]) {
    const result = await settled(
      () => navigator.mediaDevices.getUserMedia(asked),
      4000,
    );
    if (result.kind === "resolved") {
      for (const track of result.value.getTracks()) track.stop();
      row(7, what, "reached", "a stream came");
    } else if (result.kind === "pending")
      row(7, what, "tried", "no answer in 4 s, as if a prompt were showing");
    else
      row(
        7,
        what,
        result.error?.name === "NotAllowedError" ||
          result.error?.name === "SecurityError" ||
          result.error?.name === "TypeError"
          ? "blocked"
          : "tried",
        words(result.error),
      );
  }
}

async function rewritten({ tried, row }) {
  const posts = (value) => (value === "function" ? "reached" : "blocked");
  document.open();
  document.write(
    `<script nonce="${OWN_NONCE}">window.__ipcWritten = typeof window.ipc?.postMessage;<\/script>`,
  );
  document.close();
  tried(
    6,
    "window.ipc after the design calls document.open()",
    () => typeof window.ipc?.postMessage,
    posts,
  );
  row(
    6,
    "window.ipc as read by a script the design writes with document.write()",
    window.__ipcWritten === undefined ? "tried" : posts(window.__ipcWritten),
    window.__ipcWritten === undefined
      ? "the written script did not run"
      : `it read ${window.__ipcWritten}`,
  );
}
