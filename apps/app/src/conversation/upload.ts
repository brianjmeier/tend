import type { Call } from "../../../../packages/client/src/index";
import {
  PIECE_BYTES,
  type KeptFile,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  attachFailed,
  discardFailed,
  type Picked,
  type Uploaded,
} from "../composer/attachments";
import { outcomeOf, type Outcome } from "../outcome";

const CHUNK = 0x8000;

export const base64Of = (bytes: Uint8Array): string => {
  const parts: string[] = [];
  for (let at = 0; at < bytes.byteLength; at += CHUNK)
    parts.push(String.fromCharCode(...bytes.subarray(at, at + CHUNK)));
  return btoa(parts.join(""));
};

type Refusable =
  | { readonly kind: string }
  | { readonly kind: "refused"; readonly refusal: { readonly why: string } };

const whyNot = (outcome: Outcome<Refusable>, name: string): string => {
  if (outcome.kind !== "answer") return outcome.why;
  return "refusal" in outcome.answer
    ? outcome.answer.refusal.why
    : attachFailed(name);
};

const bytesOf = async (picked: Picked): Promise<Uint8Array | null> => {
  try {
    return await picked.bytes();
  } catch {
    return null;
  }
};

export const uploaded = async (
  call: Call,
  tendy: TendyId,
  picked: Picked,
): Promise<Uploaded> => {
  const bytes = await bytesOf(picked);
  if (bytes === null) return { kind: "failed", why: attachFailed(picked.name) };
  const begun = outcomeOf(
    await call("files.begin", {
      tendy,
      name: picked.name,
      mimeType: picked.mimeType,
      sizeBytes: bytes.byteLength,
    }),
  );
  if (begun.kind !== "answer" || begun.answer.kind !== "begun")
    return { kind: "failed", why: whyNot(begun, picked.name) };
  const upload = begun.answer.upload;
  for (let offset = 0; offset < bytes.byteLength; offset += PIECE_BYTES) {
    const appended = outcomeOf(
      await call("files.append", {
        tendy,
        upload,
        offset,
        data: base64Of(bytes.subarray(offset, offset + PIECE_BYTES)),
      }),
    );
    if (appended.kind !== "answer" || appended.answer.kind !== "appended")
      return { kind: "failed", why: whyNot(appended, picked.name) };
  }
  const completed = outcomeOf(await call("files.complete", { tendy, upload }));
  if (completed.kind !== "answer" || completed.answer.kind !== "kept")
    return { kind: "failed", why: whyNot(completed, picked.name) };
  return { kind: "kept", file: completed.answer.file };
};

export const discarded = async (
  call: Call,
  tendy: TendyId,
  file: KeptFile,
): Promise<string | null> => {
  const outcome = outcomeOf(
    await call("files.discard", { tendy, file: file.id }),
  );
  if (outcome.kind === "answer" && outcome.answer.kind === "discarded")
    return null;
  return discardFailed(file.name);
};
