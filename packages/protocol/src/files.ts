import { list, refined, struct, text, union, whole } from "./decode";
import { refusal, type Refusal } from "./answer";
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

export type KeptFile = {
  readonly id: FileId;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
};

export const keptFile = struct<KeptFile>({
  id: FileId,
  name: text,
  mimeType: text,
  sizeBytes: whole,
});

export const factsOf = (file: KeptFile): FileFacts => ({
  name: file.name,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
});

export const isImage = (file: { readonly mimeType: string }): boolean =>
  file.mimeType.startsWith("image/");

export type UploadStart = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
};

export const uploadStart = struct<UploadStart>({
  tendy: TendyId,
  name: text,
  mimeType: text,
  sizeBytes: whole,
});

export type Begun =
  | { readonly kind: "begun"; readonly upload: UploadId }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const begun = union<Begun>({
  begun: { upload: UploadId },
  refused: { refusal },
});

export type UploadPiece = {
  readonly tendy: TendyId;
  readonly upload: UploadId;
  readonly offset: number;
  readonly data: string;
};

export const uploadPiece = struct<UploadPiece>({
  tendy: TendyId,
  upload: UploadId,
  offset: whole,
  data: piece,
});

export type Appended =
  | { readonly kind: "appended"; readonly received: number }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const appended = union<Appended>({
  appended: { received: whole },
  refused: { refusal },
});

export type UploadOf = { readonly tendy: TendyId; readonly upload: UploadId };

export const uploadOf = struct<UploadOf>({ tendy: TendyId, upload: UploadId });

export type Completed =
  | { readonly kind: "kept"; readonly file: KeptFile }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const completed = union<Completed>({
  kept: { file: keptFile },
  refused: { refusal },
});

export type FileOf = { readonly tendy: TendyId; readonly file: FileId };

export const fileOf = struct<FileOf>({ tendy: TendyId, file: FileId });

export type Discarded =
  | { readonly kind: "discarded" }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const fileDiscarded = union<Discarded>({
  discarded: {},
  refused: { refusal },
});

export const SHARED_BYTES = 64 * 1024 * 1024;

export const SHARED_TOO_LARGE = `What the person shares from their phone is at most ${SHARED_BYTES} bytes in all.`;

export const shareStart = struct<FileFacts>({
  name: text,
  mimeType: text,
  sizeBytes: refined(whole, (size) =>
    size <= SHARED_BYTES ? null : SHARED_TOO_LARGE,
  ),
});

export type SharePiece = {
  readonly upload: UploadId;
  readonly offset: number;
  readonly data: string;
};

export const sharePiece = struct<SharePiece>({
  upload: UploadId,
  offset: whole,
  data: piece,
});

export type ShareUpload = { readonly upload: UploadId };

export const shareUpload = struct<ShareUpload>({ upload: UploadId });

export type Returned = {
  readonly words: string;
  readonly files: readonly KeptFile[];
};

export const returned = struct<Returned>({
  words: text,
  files: list(keptFile),
});
