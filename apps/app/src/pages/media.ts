import type { Call } from "../../../../packages/client/src/index";
import {
  mediaType,
  mediaWhole,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Outcome } from "../outcome";
import { PIECES_TOGETHER, pieceRead, wholeRead, type Unread } from "./pieces";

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

const UNREADABLE: Unread = {
  kind: "refused",
  cause: "undecodable",
  why: "Tend could not read this file.",
};

const STOPPED: Unread = {
  kind: "refused",
  cause: "undecodable",
  why: "This file is no longer shown.",
};

const readMedia = async (
  call: Call,
  tendy: TendyId,
  media: string,
  watched: () => boolean,
): Promise<MediaRead> => {
  const read: Outcome<Uint8Array> = wholeRead(
    await mediaWhole<Unread>(
      async (at) =>
        watched()
          ? pieceRead(
              await call("boards.media", { tendy, media, at }),
              UNREADABLE,
            )
          : { kind: "stopped", stopped: STOPPED },
      PIECES_TOGETHER,
    ),
    UNREADABLE,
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
