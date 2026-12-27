import {
  thrownWords,
  type Line,
  type LineDialed,
  type LineHeard,
  type Lines,
  type StoppableLines,
} from "./index";

const OPEN = 1;

const STOPPED = "the dial was stopped before it opened";

const bytesOf = (data: unknown): Uint8Array | null => {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data))
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
};

const lineOf = (socket: WebSocket): Line => ({
  send: (message) => {
    if (socket.readyState !== OPEN) return false;
    try {
      socket.send(message);
      return true;
    } catch {
      return false;
    }
  },
  close: (code, reason) => {
    try {
      socket.close(code, reason);
    } catch {
      socket.close();
    }
  },
});

const dialed = (
  url: string,
  heard: LineHeard,
  stop: AbortSignal,
): Promise<LineDialed> =>
  new Promise((resolve) => {
    if (stop.aborted) {
      resolve({ kind: "unreachable", why: STOPPED });
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch (error) {
      resolve({ kind: "unreachable", why: thrownWords(error) });
      return;
    }
    socket.binaryType = "arraybuffer";
    let opened = false;
    const stopped = (): void => {
      resolve({ kind: "unreachable", why: STOPPED });
      socket.close();
    };
    stop.addEventListener("abort", stopped, { once: true });
    socket.addEventListener("open", () => {
      if (stop.aborted) return;
      stop.removeEventListener("abort", stopped);
      opened = true;
      resolve({ kind: "open", line: lineOf(socket) });
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        heard.text(event.data);
        return;
      }
      const bytes = bytesOf(event.data);
      if (bytes !== null) heard.bytes(bytes);
    });
    socket.addEventListener("close", (event) => {
      if (opened) heard.closed(event.code, event.reason);
      else
        resolve({
          kind: "unreachable",
          why:
            event.reason === ""
              ? `${url} closed with code ${event.code} before it opened`
              : event.reason,
        });
    });
  });

export const realLines: Lines & StoppableLines = {
  dial: (url, heard) => dialed(url, heard, new AbortController().signal),
  dialUntil: dialed,
};
