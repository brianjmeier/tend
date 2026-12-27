import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  isImage,
  SayId,
  type FileFacts,
} from "../../../../packages/protocol/src/index";
import {
  attaching,
  type Attaching,
  type Picked,
} from "../composer/attachments";
import { shareKey, type PhonePort } from "../conversation/outbox";
import { PIECE_LIMIT, SHARE_MOST, type Share, type Surface } from "./surface";
import { base64Of, bytesOf } from "../terminal/port";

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

/** A share as it leaves the composer. */
export type SharedMessage = {
  readonly id: SayId;
  readonly words: string;
  readonly slots: readonly Attaching[];
};

export type SharedDraft = Draft & {
  readonly busy: boolean;
  readonly failure: string | null;
  readonly edit: (text: string) => void;
  readonly remove: (key: string) => void;
  /** Hands the share over to be sent, or says in the composer why it cannot go. */
  readonly handOver: () => SharedMessage | null;
  readonly discard: () => void;
  readonly later: () => void;
};

export type SharedHere = {
  readonly draft: SharedDraft | null;
  readonly port: PhonePort;
};

export const SharedContext = createContext<SharedHere | null>(null);

type Edited = { readonly text: string; readonly files: readonly number[] };

const draftOf = (share: Share, edited: Edited | undefined): Draft => ({
  id: share.id,
  text: edited?.text ?? share.text,
  files: ("files" in share ? share.files : []).flatMap((file, index) =>
    edited === undefined || edited.files.includes(index)
      ? [{ kind: "shared", key: String(index), index, file, picture: null }]
      : [],
  ),
});

const PICTURE_MOST = 8 * 1024 * 1024;

const shownAsPicture = (file: FileFacts): boolean =>
  isImage(file) && file.sizeBytes <= PICTURE_MOST;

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

const refusalOf = ({ text, files }: Draft): string | null => {
  if (text.length > SHARE_MOST)
    return "Shorten the message to 32,768 characters or fewer.";
  return files.length === 0 && text.trim() === ""
    ? "Add a message or discard this share."
    : null;
};

type Props = {
  readonly share: Share | null;
  readonly read: Surface["piece"];
  readonly ask: Surface["ask"];
  readonly onSending: Surface["onSending"];
  readonly onBack: PhonePort["onBack"];
  readonly later: (id: string) => void;
  readonly children: ReactNode;
};

export function Sharing({
  share,
  read,
  ask,
  onSending,
  onBack,
  later,
  children,
}: Props) {
  const [edits, setEdits] = useState<ReadonlyMap<string, Edited>>(
    () => new Map(),
  );
  const [sending, setSending] = useState<ReadonlySet<string>>(() => new Set());
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reach = useRef({ read, ask });
  reach.current = { read, ask };

  const edited = useCallback((id: string, edit: Edited): void => {
    setEdits((was) => new Map(was).set(id, edit));
    setFailure(null);
  }, []);

  const picked = useCallback(
    (id: SayId, index: number, facts: FileFacts): Picked => ({
      ...facts,
      piece: (offset, length) =>
        reach.current.read({ id, index, offset, length }),
      blob: null,
    }),
    [],
  );

  const port = useMemo<PhonePort>(
    () => ({
      picked,
      sending: (id) => setSending((was) => new Set(was).add(id)),
      sent: async (id) => {
        const acked = await reach.current.ask({ kind: "ack", id });
        return acked.kind === "refused" ? acked.why : null;
      },
      back: (id, text, files) => {
        edited(id, { text, files });
        setSending((was) => new Set([...was].filter((one) => one !== id)));
      },
      going: (going) => void reach.current.ask({ kind: "sending", ...going }),
      done: (failed) => void reach.current.ask({ kind: "sent", failed }),
      onSending,
      onBack,
    }),
    [picked, edited, onSending, onBack],
  );

  const active = useMemo(
    () =>
      share === null || sending.has(share.id)
        ? null
        : draftOf(share, edits.get(share.id)),
    [share, sending, edits],
  );
  const pictures = usePictures(active, read);
  useEffect(() => setFailure(null), [active?.id]);

  const discard = async (id: string): Promise<void> => {
    setBusy(true);
    const result = await ask({ kind: "ack", id });
    setBusy(false);
    if (result.kind === "refused") setFailure(result.why);
  };

  const handOver = (draft: Draft): SharedMessage | null => {
    const why = refusalOf(draft);
    setFailure(why);
    if (why !== null) return null;
    const id = SayId.spelled(draft.id);
    return {
      id,
      words: draft.text,
      slots: draft.files.map(({ index, file }) =>
        attaching(shareKey(id, index), picked(id, index, file)),
      ),
    };
  };

  const draft: SharedDraft | null =
    active === null
      ? null
      : {
          ...active,
          files: active.files.map((shared) => ({
            ...shared,
            picture: pictures.get(shared.key) ?? null,
          })),
          failure,
          busy,
          edit: (text) =>
            edited(active.id, {
              text,
              files: active.files.map((file) => file.index),
            }),
          remove: (key) =>
            edited(active.id, {
              text: active.text,
              files: active.files.flatMap((file) =>
                file.key === key ? [] : [file.index],
              ),
            }),
          handOver: () => handOver(active),
          discard: () => void discard(active.id),
          later: () => later(active.id),
        };
  return (
    <SharedContext.Provider value={{ draft, port }}>
      {children}
    </SharedContext.Provider>
  );
}
