import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { Call } from "../../../../packages/client/src/index";
import {
  isImage,
  SayId,
  type FileFacts,
  type FileId,
} from "../../../../packages/protocol/src/index";
import { thrownWords } from "../../../../packages/world/src/index";
import { noticeOf, outcomeOf } from "../outcome";
import {
  PIECE_LIMIT,
  SHARE_MOST,
  type Asked,
  type Share,
  type Surface,
} from "./surface";

export type SharedFile = {
  readonly kind: "shared";
  readonly key: string;
  readonly index: number;
  readonly file: FileFacts;
  readonly picture: string | null;
};

type Draft = {
  readonly id: string;
  readonly text: string;
  readonly files: readonly SharedFile[];
};

export type SharedDraft = Draft & {
  readonly busy: boolean;
  readonly status: string | null;
  readonly failure: string | null;
  readonly delivered: boolean;
  readonly edit: (text: string) => void;
  readonly remove: (key: string) => void;
  readonly send: () => void;
  readonly discard: () => void;
  readonly later: () => void;
};

export const SharedContext = createContext<SharedDraft | null>(null);

const draftOf = (share: Share): Draft => ({
  id: share.id,
  text: share.text,
  files:
    "files" in share
      ? share.files.map((file, index) => ({
          kind: "shared",
          key: String(index),
          index,
          file,
          picture: null,
        }))
      : [],
});

const PICTURE_MOST = 8 * 1024 * 1024;

const shownAsPicture = (file: FileFacts): boolean =>
  isImage(file) && file.sizeBytes <= PICTURE_MOST;

const bytesOf = (data: string): Uint8Array =>
  Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));

const base64Of = (bytes: Uint8Array): string => {
  const letters: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x8000)
    letters.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
  return btoa(letters.join(""));
};

const pictureOf = async (
  read: Surface["piece"],
  id: string,
  { file, index }: SharedFile,
): Promise<string> => {
  const bytes = new Uint8Array(file.sizeBytes);
  for (let offset = 0; offset < file.sizeBytes; offset += PIECE_LIMIT) {
    const length = Math.min(PIECE_LIMIT, file.sizeBytes - offset);
    bytes.set(bytesOf(await read({ id, index, offset, length })), offset);
  }
  return `data:${file.mimeType};base64,${base64Of(bytes)}`;
};

const usePictures = (
  draft: Draft | null,
  read: Surface["piece"],
): ReadonlyMap<string, string> => {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const id = draft?.id ?? null;
  useEffect(() => {
    setPictures(new Map());
    if (draft === null) return;
    let shown = true;
    for (const shared of draft.files.filter((one) => shownAsPicture(one.file)))
      void pictureOf(read, draft.id, shared).then(
        (picture) => {
          if (shown)
            setPictures((held) => new Map(held).set(shared.key, picture));
        },
        () => undefined,
      );
    return () => {
      shown = false;
    };
  }, [id]);
  return pictures;
};

type Upload = {
  readonly call: Call;
  readonly read: Surface["piece"];
  readonly report: (bytes: number) => void;
};

const upload = async (
  { call, read, report }: Upload,
  id: string,
  { file, index }: SharedFile,
): Promise<FileId> => {
  const start = outcomeOf(await call("shares.begin", file));
  if (start.kind !== "answer") throw new Error(start.why);
  if (start.answer.kind === "refused")
    throw new Error(start.answer.refusal.why);
  const upload = start.answer.upload;
  for (let offset = 0; offset < file.sizeBytes; offset += PIECE_LIMIT) {
    const length = Math.min(PIECE_LIMIT, file.sizeBytes - offset);
    const data = await read({ id, index, offset, length });
    const piece = outcomeOf(
      await call("shares.append", { upload, offset, data }),
    );
    if (piece.kind !== "answer") throw new Error(piece.why);
    if (piece.answer.kind === "refused")
      throw new Error(piece.answer.refusal.why);
    if (piece.answer.received !== offset + length)
      throw new Error("The file did not arrive in full. Try sending it again.");
    report(length);
  }
  const end = outcomeOf(await call("shares.complete", { upload }));
  if (end.kind !== "answer") throw new Error(end.why);
  if (end.answer.kind === "refused") throw new Error(end.answer.refusal.why);
  return end.answer.file.id;
};

type Delivery = { readonly uploaded: Map<number, FileId>; delivered: boolean };

const deliver = async (
  draft: Draft,
  delivery: Delivery,
  ports: Upload,
): Promise<string | null> => {
  const id = SayId.spelled(draft.id);
  const text = draft.text;
  if (text.length > SHARE_MOST)
    return "Shorten the message to 32,768 characters or fewer.";
  if (draft.files.length === 0) {
    if (text.trim() === "") return "Add a message or discard this share.";
    return noticeOf(await ports.call("shares.receive", { id, text }));
  }
  const files: FileId[] = [];
  for (const shared of draft.files) {
    const kept = delivery.uploaded.get(shared.index);
    const file = kept ?? (await upload(ports, id, shared));
    if (kept !== undefined) ports.report(shared.file.sizeBytes);
    delivery.uploaded.set(shared.index, file);
    files.push(file);
  }
  const received = await ports.call("shares.media", { id, text, files });
  if ("refusal" in received) delivery.uploaded.clear();
  return noticeOf(received);
};

type Props = {
  readonly share: Share | null;
  readonly read: Surface["piece"];
  readonly call: Call;
  readonly ack: (id: string) => Promise<Asked>;
  readonly later: (id: string) => void;
  readonly children: ReactNode;
};

export function Sharing({ share, read, call, ack, later, children }: Props) {
  const drafts = useRef(new Map<string, Draft>());
  const deliveries = useRef(new Map<string, Delivery>());
  const [active, setActive] = useState<Draft | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const busy = useRef(false);
  const pictures = usePictures(active, read);
  const id = share?.id;
  useEffect(() => {
    if (busy.current || active?.id === id) return;
    setActive(
      share === null ? null : (drafts.current.get(share.id) ?? draftOf(share)),
    );
    setFailure(null);
  }, [id, status === null]);
  const change = (next: Draft): void => {
    if (busy.current || deliveries.current.get(next.id)?.delivered) return;
    drafts.current.set(next.id, next);
    setActive(next);
    setFailure(null);
  };
  const finish = async (draft: Draft, send: boolean): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setFailure(null);
    setStatus(send ? "Sending…" : "Discarding…");
    const delivery = deliveries.current.get(draft.id) ?? {
      uploaded: new Map<number, FileId>(),
      delivered: false,
    };
    deliveries.current.set(draft.id, delivery);
    try {
      if (send && !delivery.delivered) {
        const size = draft.files.reduce(
          (total, item) => total + item.file.sizeBytes,
          0,
        );
        let sent = 0;
        const report = (bytes: number): void => {
          sent += bytes;
          setStatus(`Sending · ${Math.floor((100 * sent) / size)}%`);
        };
        const why = await deliver(draft, delivery, { call, read, report });
        if (why !== null) return setFailure(why);
        delivery.delivered = true;
      }
      const result = await ack(draft.id);
      if (result.kind === "refused")
        return setFailure(
          delivery.delivered
            ? "Sent. Try again to clear the share from this phone."
            : result.why,
        );
      drafts.current.delete(draft.id);
      deliveries.current.delete(draft.id);
      setActive(null);
    } catch (error) {
      setFailure(thrownWords(error));
    } finally {
      busy.current = false;
      setStatus(null);
    }
  };
  const value: SharedDraft | null =
    active === null
      ? null
      : {
          ...active,
          files: active.files.map((shared) => ({
            ...shared,
            picture: pictures.get(shared.key) ?? null,
          })),
          status,
          failure,
          delivered: deliveries.current.get(active.id)?.delivered === true,
          busy: status !== null,
          edit: (text) => change({ ...active, text }),
          remove: (key) =>
            change({
              ...active,
              files: active.files.filter((item) => item.key !== key),
            }),
          send: () => void finish(active, true),
          discard: () => void finish(active, false),
          later: () => later(active.id),
        };
  return (
    <SharedContext.Provider value={value}>{children}</SharedContext.Provider>
  );
}
