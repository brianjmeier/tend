import { message, variants, type MessageOf } from "./message";
import { list, refined, struct, text, whole } from "./decode";
import { refusal } from "./answer";
import { GRAMMAR, idKind, passes, TendyId, type Id } from "./ids";

export type FileId = Id<"FileId">;
export type UploadId = Id<"UploadId">;

export const FileId = idKind<FileId>("FileId", GRAMMAR, passes);
export const UploadId = idKind<UploadId>("UploadId", GRAMMAR, passes);

export const PIECE_BYTES = 1024 * 1024;

export const PIECE_TOO_LARGE = `A piece of an upload is at most ${PIECE_BYTES} bytes; send the file in more pieces.`;

export const NOT_BASE64 = "A piece of an upload is its bytes in base64.";

const BASE64 =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export const base64Bytes = (data: string): number =>
  (data.length / 4) * 3 - (data.length - data.replace(/=+$/, "").length);

const piece = refined(text, (data) => {
  if (!BASE64.test(data)) return NOT_BASE64;
  return base64Bytes(data) > PIECE_BYTES ? PIECE_TOO_LARGE : null;
});

export type FileFacts = {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
};

export const fileFacts = struct<FileFacts>({
  name: text,
  mimeType: text,
  sizeBytes: whole,
});

export type KeptFile = MessageOf<typeof keptFile>;
export const keptFile = message({
  id: FileId,
  name: text,
  mimeType: text,
  sizeBytes: whole,
});

export const factsOf = (file: FileFacts): FileFacts => ({
  name: file.name,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
});

export const isImage = (file: { readonly mimeType: string }): boolean =>
  file.mimeType.startsWith("image/");

export type UploadStart = MessageOf<typeof uploadStart>;
export const uploadStart = message({
  tendy: TendyId,
  upload: UploadId,
  name: text,
  mimeType: text,
  sizeBytes: whole,
});

export type Begun = MessageOf<typeof begun>;
export const begun = variants({
  begun: { received: whole },
  refused: { refusal },
});

export type UploadPiece = MessageOf<typeof uploadPiece>;
export const uploadPiece = message({
  tendy: TendyId,
  upload: UploadId,
  offset: whole,
  data: piece,
});

export type Appended = MessageOf<typeof appended>;
export const appended = variants({
  appended: { received: whole },
  refused: { refusal },
});

export type UploadOf = { readonly tendy: TendyId; readonly upload: UploadId };

export const uploadOf = struct<UploadOf>({ tendy: TendyId, upload: UploadId });

export type Completed = MessageOf<typeof completed>;
export const completed = variants({
  kept: { file: keptFile },
  refused: { refusal },
});

export type FileOf = { readonly tendy: TendyId; readonly file: FileId };

export const fileOf = struct<FileOf>({ tendy: TendyId, file: FileId });

export type Discarded = MessageOf<typeof fileDiscarded>;
export const fileDiscarded = variants({
  discarded: {},
  refused: { refusal },
});

export const SHARED_BYTES = 64 * 1024 * 1024;

export const SHARED_TOO_LARGE = `What the person shares from their phone is at most ${SHARED_BYTES} bytes in all.`;

export type ShareStart = FileFacts & ShareUpload;

export const shareStart = struct<ShareStart>({
  upload: UploadId,
  name: text,
  mimeType: text,
  sizeBytes: refined(whole, (size) =>
    size <= SHARED_BYTES ? null : SHARED_TOO_LARGE,
  ),
});

export type SharePiece = MessageOf<typeof sharePiece>;
export const sharePiece = message({
  upload: UploadId,
  offset: whole,
  data: piece,
});

export type ShareUpload = { readonly upload: UploadId };

export const shareUpload = struct<ShareUpload>({ upload: UploadId });

export type Returned = MessageOf<typeof returned>;
export const returned = message({
  words: text,
  files: list(keptFile),
});
