import { isRecord } from "tend";
import type { Said } from "./conversation";

export type Hit = {
  readonly channel_id: string;
  readonly name: string;
  readonly ts: string;
  readonly thread_ts: string | null;
  readonly author: string;
  readonly text: string;
  readonly permalink: string | null;
};

type Pagination =
  | { readonly kind: "end" }
  | { readonly kind: "cap" }
  | { readonly kind: "more"; readonly cursor: string };
type Page = { readonly hits: Hit[]; readonly pagination: Pagination };

export const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && /^\d{10}\.\d{6}$/.test(value);

export const jsonOf = (words: string): unknown => {
  try {
    return JSON.parse(words);
  } catch {
    return null;
  }
};

const BODY = /^(?:Text|Message):[ \t]*\n?/im;

const hitOf = (block: string): Hit | null => {
  const body = BODY.exec(block);
  if (body === null) return null;
  const header = block.slice(0, body.index);
  const channel =
    /^Channel:[ \t]*(.*?)[ \t]*\((?:ID: )?([CDG][A-Z0-9]+)\)/m.exec(header);
  const author = /^(?:From|Author):[ \t]*(.+)$/im.exec(header)?.[1]?.trim();
  const ts = /^(?:Message[ _])?TS:[ \t]*(\S+)/im.exec(header)?.[1];
  const permalink =
    /^Permalink:.*?(https:\/\/[\w.-]+\.slack\.com\/archives\/[^\s)>]+)/im.exec(
      header,
    )?.[1] ?? null;
  const thread =
    /^Thread[ _]TS:[ \t]*(\S+)/im.exec(header)?.[1] ??
    (permalink && /[?&]thread_ts=(\d+\.\d+)/.exec(permalink)?.[1]) ??
    null;
  if (
    !channel ||
    !author ||
    !isTimestamp(ts) ||
    (thread !== null && !isTimestamp(thread))
  )
    return null;
  return {
    channel_id: channel[2]!,
    name: channel[1]!,
    author,
    ts,
    thread_ts: thread,
    permalink,
    text: block.slice(body.index + body[0].length).trimEnd(),
  };
};

const hitsOf = (words: string): Hit[] | null => {
  const lines = words.replaceAll("\r\n", "\n").trim();
  if (lines === "" || /^No (?:messages|results) found\b/i.test(lines))
    return [];
  const heading = /^## Messages \((\d+) results?\)$/m.exec(
    lines.split(BODY, 1)[0]!,
  );
  const count = heading ? Number(heading[1]) : null;
  const headers = [
    ...lines.matchAll(
      /^(?:### |--- )(?:Result|Message) (\d+) of (\d+)(?: ---)?[ \t]*$/gm,
    ),
  ];
  const first = headers[0];
  if (
    !first ||
    BODY.test(lines.slice(0, first.index)) ||
    (first[1] === "1" && first[2] === "1")
  ) {
    if (count === 0 && !BODY.test(lines)) return [];
    if (count !== null && count !== 1) return null;
    const single = hitOf(lines);
    return single === null ? null : [single];
  }
  if (count !== null && count !== headers.length) return null;
  const hits: Hit[] = [];
  for (const [index, header] of headers.entries()) {
    if (Number(header[1]) !== index + 1 || Number(header[2]) !== headers.length)
      return null;
    const hit = hitOf(lines.slice(header.index, headers[index + 1]?.index));
    if (hit === null) return null;
    hits.push(hit);
  }
  return hits;
};

const paginationOf = (data: Record<string, unknown>): Pagination | null => {
  const info = data["pagination_info"];
  const metadata = isRecord(data["response_metadata"])
    ? data["response_metadata"]
    : data;
  const page = isRecord(info) ? info : data;
  const warnings = metadata["warnings"];
  if (
    data["page_limit_reached"] === true ||
    page["page_limit_reached"] === true ||
    (Array.isArray(warnings) && warnings.includes("search_page_limit_reached"))
  )
    return { kind: "cap" };
  const cursor =
    page["cursor"] ?? page["next_cursor"] ?? metadata["next_cursor"];
  if (cursor != null && typeof cursor !== "string") return null;
  if (cursor) return { kind: "more", cursor };
  if (typeof info === "string" && info.trim()) {
    const token = /\bcursor[:=\s]+[`"']?([^\s`"']+)/i.exec(info)?.[1];
    if (token) return { kind: "more", cursor: token };
    if (!/no more (?:pages|results)/i.test(info)) return null;
  } else if (info != null && typeof info !== "string" && !isRecord(info))
    return null;
  if (page["has_more"] === true || data["has_more"] === true) return null;
  return { kind: "end" };
};

export const pageOf = ({
  words,
  structured,
}: Extract<Said, { kind: "said" }>): Page | null => {
  const parsed = jsonOf(words);
  const data: Record<string, unknown> = {
    ...(isRecord(parsed) ? parsed : {}),
    ...(isRecord(structured) ? structured : {}),
  };
  const messages =
    data["messages"] ?? data["results"] ?? (words.trim() || null);
  if (typeof messages !== "string" || data["error"] || data["ok"] === false)
    return null;
  const hits = hitsOf(messages);
  const pagination = paginationOf(data);
  if (hits === null || pagination === null) return null;
  return { hits, pagination };
};
