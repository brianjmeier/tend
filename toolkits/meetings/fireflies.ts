import {
  isRecord,
  nullable,
  refusal,
  stampOf,
  text,
  type Got,
  type Json,
  type Refusing,
  type Tend,
} from "tend";

import { NOT_READY } from "./kept";

export const FIREFLIES = "https://api.fireflies.ai/graphql";

export const KEY = "meetings.fireflies.key";

const PAGE = 50;

const PAGES_AT_MOST = 20;

export const LISTED_AT_MOST = PAGE * PAGES_AT_MOST;

export const NO_KEY = `Fireflies needs an API key: set the secret ${KEY}`;

export type Listed = {
  readonly id: string;
  readonly title: string;
  readonly date: number;
};

type Listing = { readonly meetings: readonly Listed[]; readonly cut: boolean };

export type Said = { readonly speaker: string; readonly words: string };

export type Transcript = Listed & {
  readonly attendees: readonly string[];
  readonly overview: string;
  readonly actions: string;
  readonly link: string | null;
  readonly said: readonly Said[];
};

export type Fireflies = {
  list(since: number): Promise<Got<Listing>>;
  read(id: string): Promise<Got<Transcript>>;
};

const LIST_QUERY = `query MeetingsSince($fromDate: DateTime, $limit: Int, $skip: Int) {
  transcripts(fromDate: $fromDate, limit: $limit, skip: $skip) { id title date dateString }
}`;

const READ_QUERY = `query MeetingRead($id: String!) {
  transcript(id: $id) {
    id title date dateString transcript_url participants
    meeting_attendees { displayName email name }
    summary { overview action_items }
    sentences { index speaker_name text }
  }
}`;

const no = (kind: Refusing, why: string): Got<never> => ({
  kind: "refused",
  refusal: refusal(kind, why),
});

const at = (value: unknown, field: string): unknown =>
  isRecord(value) ? value[field] : null;

const textAt = (value: unknown, field: string): string | null => {
  const found = at(value, field);
  return typeof found === "string" && found.trim() !== "" ? found.trim() : null;
};

const listAt = (value: unknown, field: string): readonly unknown[] => {
  const found = at(value, field);
  return Array.isArray(found) ? found : [];
};

const dateOf = (value: unknown): number | null => {
  const ms = at(value, "date");
  if (typeof ms === "number" && Number.isFinite(ms)) return Math.round(ms);
  const iso = textAt(value, "dateString");
  const parsed = iso === null ? Number.NaN : Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
};

const UNTITLED = "a meeting with no title";

const listedOf = (value: unknown): Listed | null => {
  const id = textAt(value, "id");
  const date = dateOf(value);
  return id === null || date === null
    ? null
    : { id, title: textAt(value, "title") ?? UNTITLED, date };
};

const attendeesOf = (value: unknown): readonly string[] => {
  const met = listAt(value, "meeting_attendees").flatMap(
    (one) =>
      textAt(one, "displayName") ??
      textAt(one, "name") ??
      textAt(one, "email") ??
      [],
  );
  const named =
    met.length > 0
      ? met
      : listAt(value, "participants").flatMap((one) =>
          typeof one === "string" && one.trim() !== "" ? [one.trim()] : [],
        );
  return [...new Set(named)];
};

const SOMEONE = "Someone";

const saidOf = (value: unknown): readonly Said[] =>
  listAt(value, "sentences").flatMap((one) => {
    const words = textAt(one, "text");
    return words === null
      ? []
      : [{ speaker: textAt(one, "speaker_name") ?? SOMEONE, words }];
  });

const transcriptOf = (value: unknown): Transcript | null => {
  const listed = listedOf(value);
  if (listed === null) return null;
  const summary = at(value, "summary");
  return {
    ...listed,
    attendees: attendeesOf(value),
    overview: textAt(summary, "overview") ?? "",
    actions: textAt(summary, "action_items") ?? "",
    link: textAt(value, "transcript_url"),
    said: saidOf(value),
  };
};

const keyOf = (tend: Tend): string | null => {
  const read = tend.setting(KEY, nullable(text));
  return read.kind === "refused" ||
    read.value === null ||
    read.value.trim() === ""
    ? null
    : read.value.trim();
};

const parsed = (body: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
};

const errorsIn = (body: unknown): string | null => {
  const errors = listAt(body, "errors");
  return errors.length === 0
    ? null
    : errors
        .map(
          (one) =>
            textAt(one, "message") ?? "an error Fireflies gave no words for",
        )
        .join("; ");
};

const asked = async (
  tend: Tend,
  query: string,
  variables: Json,
): Promise<Got<unknown>> => {
  const key = keyOf(tend);
  if (key === null) return no("invalid", NO_KEY);
  const sent = await tend.world.http.send(
    {
      method: "POST",
      url: FIREFLIES,
      redirects: "answer",
      socket: null,
      headers: [
        ["authorization", `Bearer ${key}`],
        ["content-type", "application/json"],
      ],
      body: new TextEncoder().encode(JSON.stringify({ query, variables })),
    },
    tend.signal,
  );
  if (sent.kind !== "response")
    return no("unreachable", `Fireflies could not be reached: ${sent.why}`);
  const body = parsed(sent.body);
  const errors = errorsIn(body);
  if (sent.status === 401 || sent.status === 403)
    return no(
      "denied",
      `Fireflies refused the API key in ${KEY}: ${errors ?? `HTTP ${sent.status}`}. Set ${KEY} to a working key`,
    );
  if (sent.status < 200 || sent.status >= 300)
    return no(
      "unreachable",
      `Fireflies answered HTTP ${sent.status}${errors === null ? "" : `: ${errors}`}`,
    );
  if (errors !== null)
    return no("invalid", `Fireflies refused the request: ${errors}`);
  return { kind: "value", value: at(body, "data") };
};

const listed = async (tend: Tend, since: number): Promise<Got<Listing>> => {
  const found: Listed[] = [];
  for (const page of Array.from({ length: PAGES_AT_MOST }, (_, n) => n)) {
    const read = await asked(tend, LIST_QUERY, {
      fromDate: stampOf(since),
      limit: PAGE,
      skip: page * PAGE,
    });
    if (read.kind !== "value") return read;
    const rows = listAt(read.value, "transcripts");
    found.push(...rows.flatMap((one) => listedOf(one) ?? []));
    if (rows.length < PAGE)
      return { kind: "value", value: { meetings: found, cut: false } };
  }
  return { kind: "value", value: { meetings: found, cut: true } };
};

const read = async (tend: Tend, id: string): Promise<Got<Transcript>> => {
  const got = await asked(tend, READ_QUERY, { id });
  if (got.kind !== "value") return got;
  const transcript = transcriptOf(at(got.value, "transcript"));
  return transcript === null
    ? no("gone", NOT_READY)
    : { kind: "value", value: transcript };
};

export const firefliesOver = (tend: Tend): Fireflies => ({
  list: (since) => listed(tend, since),
  read: (id) => read(tend, id),
});
