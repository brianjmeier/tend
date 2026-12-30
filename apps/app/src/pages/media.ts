import { refusal, type Call } from "../../../../packages/client/src/index";
import {
  mediaType,
  mediaWhole,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { readInPieces } from "./pieces";

export type MediaRead =
  | { readonly kind: "ready"; readonly url: string }
  | { readonly kind: "failed"; readonly why: string };

export type WatchMedia = (
  tendy: TendyId,
  media: string,
  show: (read: MediaRead) => void,
) => () => void;

type Entry = {
  readonly reading: Promise<MediaRead>;
  count: number;
};

const NOT_SHOWN = refusal("gone", "This file is no longer shown.");

const readMedia = async (
  call: Call,
  tendy: TendyId,
  media: string,
  watched: () => boolean,
): Promise<MediaRead> => {
  const read = await readInPieces(
    mediaWhole,
    async (at) =>
      watched() ? call("boards.media", { tendy, media, at }) : NOT_SHOWN,
    "Tend could not read this file.",
  );
  if (read.kind !== "answer") return { kind: "failed", why: read.why };
  return {
    kind: "ready",
    url: URL.createObjectURL(
      new Blob([read.answer as Uint8Array<ArrayBuffer>], {
        type: mediaType(media) ?? "",
      }),
    ),
  };
};

export const watchMedia = (call: Call): WatchMedia => {
  const entries = new Map<string, Entry>();
  return (tendy, media, show) => {
    const key = `${tendy}/${media}`;
    const opened = (): Entry => {
      const entry: Entry = {
        count: 0,
        reading: Promise.resolve().then(() =>
          readMedia(call, tendy, media, () => entry.count > 0),
        ),
      };
      entries.set(key, entry);
      return entry;
    };
    const entry = entries.get(key) ?? opened();
    entry.count += 1;
    let watching = true;
    void entry.reading.then((read) => {
      if (read.kind === "failed" && entries.get(key) === entry)
        entries.delete(key);
      if (watching) show(read);
    });
    return () => {
      if (!watching) return;
      watching = false;
      entry.count -= 1;
      if (entry.count > 0) return;
      if (entries.get(key) === entry) entries.delete(key);
      void entry.reading.then((read) => {
        if (read.kind === "ready") URL.revokeObjectURL(read.url);
      });
    };
  };
};
