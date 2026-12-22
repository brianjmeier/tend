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

export const NO_OWNER = `Fireflies does not say who owns the API key in ${KEY}, so no meeting is read`;

export const NOT_YOURS =
  "Fireflies does not say it recorded this meeting for the owner of the key, so it is not read";

export type Listed = {
  readonly id: string;
  readonly title: string;
  readonly date: number;
};

type Listing = {
  readonly meetings: readonly Listed[];
  readonly cut: boolean;
  readonly unowned: number;
};

export type Said = { readonly speaker: string; readonly words: string };

export type Transcript = Listed & {
  readonly attendees: readonly string[];
  readonly overview: string;
  readonly actions: string;
  readonly link: string | null;
  readonly said: readonly Said[];
};

export type RecordedFor = "owner" | "another" | "nobody";

export type Fireflies = {
  list(since: number): Promise<Got<Listing>>;
  read(id: string): Promise<Got<Transcript>>;
  recordedFor(id: string): Promise<Got<RecordedFor>>;
};

const OWNER_QUERY = `query MeetingsOwner { user { user_id } }`;

const LIST_QUERY = `query MeetingsSince($owner: String, $fromDate: DateTime, $limit: Int, $skip: Int) {
  transcripts(user_id: $owner, fromDate: $fromDate, limit: $limit, skip: $skip) {
    id title date dateString
    user { user_id }
  }
}`;

const READ_QUERY = `query MeetingRead($id: String!) {
  user { user_id }
  transcript(id: $id) {
    id title date dateString transcript_url participants
    user { user_id }
    meeting_attendees { displayName email name }
    summary { overview action_items }
    sentences { index speaker_name text }
  }
}`;

const RECORDED_FOR_QUERY = `query MeetingRecordedFor($id: String!) {
  user { user_id }
  transcript(id: $id) { id user { user_id } }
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

const ownerOf = (value: unknown): string | null =>
  textAt(at(value, "user"), "user_id");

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

const hidesOneOwner = (error: unknown): boolean => {
  const path = listAt(error, "path");
  return path.length > 1 && path.at(-1) === "user";
};

const notFound = (error: unknown): boolean =>
  textAt(error, "code") === "object_not_found";

// Fireflies says the same of a user it does not find, which may be the key's own.
const meetingNotFound = (error: unknown): boolean =>
  notFound(error) &&
  textAt(at(at(error, "extensions"), "metadata"), "objectType") !== "User";

const saysNoOwner = (error: unknown): boolean =>
  hidesOneOwner(error) &&
  (notFound(error) || textAt(error, "code") === "not_in_team");

const wordsIn = (errors: readonly unknown[]): string | null =>
  errors.length === 0
    ? null
    : errors
        .map(
          (one) =>
            textAt(one, "message") ?? "an error Fireflies gave no words for",
        )
        .join("; ");

const asked = async (
  tend: Tend,
  query: string,
  variables: Json,
  passes: (error: unknown) => boolean,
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
  const refused = listAt(body, "errors").filter((one) => !passes(one));
  const errors = wordsIn(refused);
  if (sent.status === 401 || sent.status === 403)
    return no(
      "denied",
      `Fireflies refused the API key in ${KEY}: ${errors ?? `HTTP ${sent.status}`}. Set ${KEY} to a working key`,
    );
  const refusedRequest = `Fireflies refused the request: ${errors}`;
  if (errors !== null && refused.every(meetingNotFound))
    return no("gone", refusedRequest);
  if (sent.status < 200 || sent.status >= 300)
    return no(
      "unreachable",
      `Fireflies answered HTTP ${sent.status}${errors === null ? "" : `: ${errors}`}`,
    );
  if (errors !== null) return no("invalid", refusedRequest);
  return { kind: "value", value: at(body, "data") };
};

const listed = async (tend: Tend, since: number): Promise<Got<Listing>> => {
  const asker = await asked(tend, OWNER_QUERY, {}, hidesOneOwner);
  if (asker.kind !== "value") return asker;
  const owner = ownerOf(asker.value);
  if (owner === null) return no("denied", NO_OWNER);
  const own: Listed[] = [];
  let unowned = 0;
  const listing = (cut: boolean): Got<Listing> => ({
    kind: "value",
    value: { meetings: own, cut, unowned: own.length === 0 ? unowned : 0 },
  });
  for (const page of Array.from({ length: PAGES_AT_MOST }, (_, n) => n)) {
    const read = await asked(
      tend,
      LIST_QUERY,
      { owner, fromDate: stampOf(since), limit: PAGE, skip: page * PAGE },
      hidesOneOwner,
    );
    if (read.kind !== "value") return read;
    const rows = listAt(read.value, "transcripts");
    own.push(
      ...rows.flatMap((one) =>
        ownerOf(one) === owner ? (listedOf(one) ?? []) : [],
      ),
    );
    unowned += rows.filter((one) => ownerOf(one) === null).length;
    if (rows.length < PAGE) return listing(false);
  }
  return listing(true);
};

const read = async (tend: Tend, id: string): Promise<Got<Transcript>> => {
  const got = await asked(tend, READ_QUERY, { id }, hidesOneOwner);
  if (got.kind !== "value") return got;
  const found = at(got.value, "transcript");
  const transcript = transcriptOf(found);
  if (transcript === null) return no("gone", NOT_READY);
  const owner = ownerOf(got.value);
  return owner === null || ownerOf(found) !== owner
    ? no("denied", NOT_YOURS)
    : { kind: "value", value: transcript };
};

const recordedFor = async (
  tend: Tend,
  id: string,
): Promise<Got<RecordedFor>> => {
  const got = await asked(tend, RECORDED_FOR_QUERY, { id }, saysNoOwner);
  if (got.kind === "refused" && got.refusal.kind.kind === "gone")
    return { kind: "value", value: "nobody" };
  if (got.kind !== "value") return got;
  const owner = ownerOf(got.value);
  if (owner === null) return no("denied", NO_OWNER);
  const named = ownerOf(at(got.value, "transcript"));
  if (named === null) return { kind: "value", value: "nobody" };
  return { kind: "value", value: named === owner ? "owner" : "another" };
};

export const firefliesOver = (tend: Tend): Fireflies => ({
  list: (since) => listed(tend, since),
  read: (id) => read(tend, id),
  recordedFor: (id) => recordedFor(tend, id),
});
