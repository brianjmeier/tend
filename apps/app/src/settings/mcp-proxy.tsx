import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { Place } from "../shell/tabs";
import {
  dropKept,
  keptOpened,
  useKept,
  useKeptAt,
  type OpenedEntry,
} from "./kept-entry";

import type {
  Call,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import {
  isRecord,
  MCP_PROXY_REDIRECT_URL,
  mcpProxyServersIn,
  mcpProxyServersRead,
  sameMcpProxySignIn,
  SettingId,
  valueAt,
  type Answer,
  type Json,
  type ListedSetting,
  type McpProxyClientTarget,
  type McpProxySecret,
  type McpProxyServer,
  type McpProxyServerRow,
  type McpProxySignInStarted,
  type McpProxyToolListed,
} from "../../../../packages/protocol/src/index";
import type { ToolsRead } from "../../../../packages/view/src/item-fields";
import { FIELD } from "../kit/field";
import { cx, Icon } from "../kit/icons";
import { Press, pressClass } from "../kit/primitives";
import { Status } from "../kit/status";
import type { Notice } from "../kit/refusal";
import { noticeOf, outcomeOf } from "../outcome";
import { shown } from "./edits";
import type { DeclaredState } from "./use-declared";
import { offersOf, type RowAt } from "./row-at";
import {
  FieldSaid,
  ItemEntry,
  NO_EXTRA,
  NOTHING_FIXED,
  toolsRead,
  type Fixed,
  type ItemExtra,
} from "./item-entry";
import { Opener, useFocusBack } from "./focus-back";
import { Note } from "./note";
import { MARK } from "./row";
import { RecordLine, Records, RemovePress } from "../kit/records";
import { useMcpProxyRows } from "./use-mcp-proxy-rows";
import { Loader } from "../kit/loader";
import { useWords } from "../transcript/words-context";
import { OutsideLink } from "../transcript/outside-link";

export const MCP_PROXY_SERVERS = SettingId.spelled("mcpProxy.servers");

export const LANDED_LABEL = "Address the sign-in page landed on";

const SECRET_LABEL = "Client secret";

const NO_SECRET_TYPED = "Paste the secret the client's app was given.";

type Called<A> = Promise<A | Refused | Waits>;

export type McpProxyCalls = {
  readonly machine: string;
  readonly list: () => Called<readonly McpProxyServerRow[]>;
  readonly tools: (server: string) => Called<readonly McpProxyToolListed[]>;
  readonly begin: (server: string) => Called<McpProxySignInStarted>;
  readonly complete: (key: string, landing: string) => Called<Answer>;
  readonly signOut: (server: string) => Called<Answer>;
  readonly keep: (
    server: string,
    secret: string,
    expected: McpProxyClientTarget,
  ) => Called<Answer>;
};

export type McpProxyPlace =
  | { readonly kind: "none" }
  | { readonly kind: "here"; readonly calls: McpProxyCalls };

export const mcpProxyCalls = (call: Call, machine: string): McpProxyCalls => ({
  machine,
  list: () => call("mcpProxy.list", { machine }),
  tools: (server) => call("mcpProxy.tools", { machine, server }),
  begin: (server) => call("mcpProxy.signIn.begin", { machine, server }),
  complete: (key, landing) =>
    call("mcpProxy.signIn.complete", { machine, key, landing }),
  signOut: (server) => call("mcpProxy.signOut", { machine, server }),
  keep: (server, secret, expected) =>
    call("mcpProxy.client.keep", { machine, server, secret, expected }),
});

const UNSAVED: ToolsRead = { kind: "unsaved" };

type SignIn =
  | { readonly kind: "idle" }
  | { readonly kind: "opening" | "finishing"; readonly server: string }
  | {
      readonly kind: "waiting";
      readonly server: string;
      readonly started: McpProxySignInStarted;
      readonly retry: boolean;
    };

type Opened = OpenedEntry<string>;

const CLOSED: Opened = { kind: "closed" };

const ADDING: Opened = { kind: "adding" };

const isServer = (at: unknown): at is string => typeof at === "string";

const NAMED: readonly Fixed[] = [
  {
    path: ["name"],
    why: "Its sign-in is kept by this name: to rename it, remove it and add it again.",
  },
];

const nameOf = (server: Json): string =>
  isRecord(server) && typeof server.name === "string" ? server.name : "";

const asList = (value: Json): readonly Json[] =>
  Array.isArray(value) ? value : [];

const ownServers = (
  listed: ListedSetting,
  state: DeclaredState,
  at: RowAt,
): readonly Json[] =>
  asList(
    mcpProxyServersRead(
      shown(listed, state.edits.get(listed.setting.id), at.here).value,
    ),
  );

const onEnter =
  (go: () => void, cancel: () => void) =>
  (event: KeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      go();
    }
  };

function Landing({
  server,
  started,
  retry,
  onLanded,
  onCancel,
}: {
  readonly server: string;
  readonly started: McpProxySignInStarted;
  readonly retry: boolean;
  readonly onLanded: (landing: string) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState("");
  const finish = (): void => {
    const landing = draft.trim();
    if (landing === "") return;
    setDraft("");
    onLanded(landing);
  };
  return (
    <div
      className="flex min-w-0 flex-col gap-2 py-2"
      data-mcp-proxy-sign-in={server}
    >
      <p className="m-0 text-meta text-muted">
        Approve in your browser, then copy the full address from the address
        bar. Paste it here even if the page doesn’t load.
      </p>
      {!retry && (
        <div>
          <OutsideLink
            href={started.url}
            className={cx(pressClass("quiet"), "no-underline")}
          >
            <Icon name="external" size={14} />
            Open the sign-in page again
          </OutsideLink>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          aria-label={LANDED_LABEL}
          autoComplete="off"
          autoFocus
          onPaste={(event) => event.stopPropagation()}
          placeholder="Paste the return address"
          value={draft}
          className={cx(
            FIELD,
            "w-[250px] max-w-full font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint",
          )}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={onEnter(finish, onCancel)}
        />
        <button
          type="button"
          className={pressClass("primary")}
          onClick={finish}
          disabled={draft.trim() === ""}
        >
          <Icon name="check" size={14} /> Finish signing in
        </button>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  );
}

const brings = (server: Json): boolean =>
  valueAt(server, ["signIn", "kind"]) === "brought";

const SECRET_FIELD = cx(FIELD, "w-[250px] max-w-full font-mono text-fact");

type Keys = ((event: KeyboardEvent<HTMLInputElement>) => void) | null;

function SecretInput({
  value,
  onChange,
  keys,
  drawn,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly keys: Keys;
  readonly drawn: string;
}) {
  return (
    <input
      type="password"
      aria-label={SECRET_LABEL}
      autoComplete="new-password"
      value={value}
      className={drawn}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={keys ?? undefined}
    />
  );
}

function SecretField({
  value,
  said,
  onChange,
}: {
  readonly value: string;
  readonly said: string | null;
  readonly onChange: (value: string) => void;
}) {
  return (
    <div
      data-field="secret"
      className="flex flex-wrap items-center gap-2 text-meta text-muted"
    >
      <span className="w-[88px] break-words">{SECRET_LABEL}</span>
      <SecretInput
        value={value}
        onChange={onChange}
        keys={null}
        drawn={cx(FIELD, "flex-1")}
      />
      {said === null ? null : <FieldSaid words={said} />}
    </div>
  );
}

type ShownSecret = Exclude<McpProxySecret, { readonly kind: "unasked" }>;

const secretWords = (secret: ShownSecret): string => {
  if (secret.kind === "missing") return "no client secret kept";
  if (secret.sentTo === null) return "client secret kept";
  return `client secret kept, sent only to ${secret.sentTo}`;
};

function SecretLine({
  secret,
  onKeep,
}: {
  readonly secret: ShownSecret;
  readonly onKeep: (secret: string) => Promise<string | null>;
}) {
  const kept = secret.kind === "kept";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const close = (): void => {
    setOpen(false);
    setDraft("");
    setSaid(null);
  };
  const typed = (value: string): void => {
    setSaid(null);
    setDraft(value);
  };
  const keep = async (): Promise<void> => {
    if (draft.trim() === "") return setSaid(NO_SECRET_TYPED);
    const why = await onKeep(draft);
    if (why === null) return close();
    setSaid(why);
  };
  return (
    <div
      data-mcp-proxy-secret={kept ? "kept" : "missing"}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx(MARK, "break-words")}>{secretWords(secret)}</span>
        {open ? null : (
          <Press
            kind="ghost"
            icon={kept ? "pencil" : "plus"}
            onClick={() => setOpen(true)}
          >
            {kept ? "Replace the client secret" : "Keep the client secret"}
          </Press>
        )}
      </div>
      {open ? (
        <div data-field="secret" className="flex flex-wrap items-center gap-2">
          <SecretInput
            value={draft}
            onChange={typed}
            keys={onEnter(() => void keep(), close)}
            drawn={SECRET_FIELD}
          />
          <Press kind="primary" icon="check" onClick={() => void keep()}>
            Keep the secret
          </Press>
          <Press kind="ghost" icon="x" onClick={close}>
            Cancel
          </Press>
          {said === null ? null : <FieldSaid words={said} />}
        </div>
      ) : null}
    </div>
  );
}

function useMcpSignIn(
  calls: McpProxyCalls,
  fail: (why: string | null) => void,
  refresh: () => Promise<void>,
) {
  const [flow, setFlow] = useState<SignIn>({ kind: "idle" });
  const { open } = useWords();
  const serial = useRef(0);
  const cancel = () => {
    serial.current++;
    setFlow({ kind: "idle" });
  };
  useEffect(
    () => () => {
      serial.current++;
    },
    [calls.machine],
  );
  const begin = async (row: McpProxyServerRow) => {
    const server = row.name;
    const request = ++serial.current;
    fail(null);
    setFlow({ kind: "opening", server });
    try {
      const outcome = outcomeOf(await calls.begin(server));
      if (request !== serial.current) return;
      if (outcome.kind !== "answer") {
        cancel();
        return fail(outcome.why);
      }
      const check = outcomeOf(await calls.list());
      if (request !== serial.current) return;
      if (check.kind !== "answer") {
        cancel();
        return fail(check.why);
      }
      const current = check.answer.find((one) => one.name === row.name);
      if (
        !current ||
        current.url !== row.url ||
        !sameMcpProxySignIn(current.signIn, row.signIn)
      ) {
        cancel();
        return fail("The server changed. Check its address and sign in again.");
      }
      const started = outcome.answer;
      const url = URL.parse(started.url);
      if (
        !url ||
        url.username ||
        url.password ||
        (url.protocol !== "https:" &&
          !(
            url.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
          ))
      ) {
        cancel();
        return fail("This server returned an unsafe sign-in address.");
      }
      setFlow({ kind: "waiting", server, started, retry: false });
      try {
        open(started.url);
      } catch {
        fail("Your browser didn’t open. Use the sign-in link below.");
      }
    } catch {
      if (request !== serial.current) return;
      cancel();
      fail(
        "Couldn’t start sign-in. Check the machine connection and try again.",
      );
    }
  };
  const complete = async (landing: string) => {
    if (flow.kind !== "waiting") return;
    const request = ++serial.current;
    setFlow({ kind: "finishing", server: flow.server });
    try {
      const why = noticeOf(await calls.complete(flow.started.key, landing));
      if (request !== serial.current) return;
      fail(why);
      setFlow(why === null ? { kind: "idle" } : { ...flow, retry: true });
      await refresh();
    } catch {
      if (request !== serial.current) return;
      cancel();
      fail("Couldn’t verify sign-in. Check the connection and try again.");
    }
  };
  const busy = flow.kind === "opening" || flow.kind === "finishing";
  const progress = flow.kind === "opening" ? "Opening browser…" : "Signing in…";
  const button = (row: McpProxyServerRow) => {
    const { name, signedIn } = row;
    if (flow.kind === "waiting" && flow.server === name && !flow.retry) {
      return (
        <span
          role="status"
          className="inline-flex items-center gap-2 text-meta text-accent-text"
        >
          <Icon name="external" size={14} />
          Waiting for return address
        </span>
      );
    }
    const restart =
      flow.kind === "waiting" && flow.server === name && flow.retry;
    const label = signedIn ? "Sign in again" : "Sign in";
    if (busy && flow.server === name)
      return (
        <button
          type="button"
          disabled
          aria-busy="true"
          className={cx(
            pressClass("ghost"),
            "disabled:opacity-100! text-accent-text!",
          )}
        >
          <Loader />
          <span role="status">{progress}</span>
        </button>
      );
    return (
      <button
        type="button"
        disabled={busy}
        className={pressClass("ghost")}
        onClick={() => void begin(row)}
      >
        <Icon name="external" size={14} />
        {restart ? "Restart sign-in" : label}
      </button>
    );
  };
  const landing = (name: string) =>
    flow.kind === "waiting" && flow.server === name ? (
      <Landing
        key={flow.started.key}
        server={name}
        started={flow.started}
        retry={flow.retry}
        onLanded={(value) => void complete(value)}
        onCancel={cancel}
      />
    ) : null;
  const cancelFor = (server: string) => {
    if (flow.kind !== "idle" && flow.server === server) cancel();
  };
  return { flow, busy, begin, cancel, cancelFor, button, landing };
}

function ServerEnds({
  row,
  signIn,
  onSignOut,
  onEdit,
  onRemove,
}: {
  readonly row: McpProxyServerRow;
  readonly signIn: ReturnType<typeof useMcpSignIn>;
  readonly onSignOut: () => void;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
}) {
  return (
    <>
      {signIn.button(row)}
      {row.signedIn ? (
        <Press kind="ghost" icon="undo" onClick={onSignOut}>
          Sign out
        </Press>
      ) : null}
      <Opener name={`server:${row.name}`}>
        <Press kind="ghost" icon="pencil" onClick={onEdit}>
          Edit
        </Press>
      </Opener>
      <RemovePress name={row.name} onRemove={onRemove} />
    </>
  );
}

const emptyWords: Readonly<
  Record<"read" | "reading" | "refused", string | null>
> = {
  read: "No server is added yet.",
  reading: "Reading the servers.",
  refused: null,
};

export function McpProxyRows({
  listed,
  state,
  calls,
  at,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly calls: McpProxyCalls;
  readonly at: RowAt;
}) {
  const keptAt = useKeptAt(at, listed.setting.id);
  const openedKept = useKept<Opened>(
    keptAt("opened"),
    CLOSED,
    keptOpened(isServer),
  );
  const opened = openedKept.value;
  const setOpened = openedKept.set;
  const entryKept = (one: Opened): Place =>
    keptAt(one.kind === "editing" ? `server.${one.at}` : "new");
  const { root, backTo } = useFocusBack();
  const [secret, setSecret] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const open = (next: Opened) => {
    setSecret("");
    setNotice(null);
    setOpened(next);
  };
  const close = (): void => {
    backTo(opened.kind === "editing" ? `server:${opened.at}` : "add");
    dropKept(entryKept(opened));
    openedKept.drop(CLOSED);
    setSecret("");
  };
  const [busy, setBusy] = useState<string | null>(null);
  const setting = listed.setting;
  const control = setting.control;
  const own = ownServers(listed, state, at);
  const { rows, read } = useMcpProxyRows(calls, setting.value);
  const offers = {
    ...offersOf(at),
    toolsOf: async (server: string) =>
      own.some((one) => nameOf(one) === server)
        ? toolsRead(await calls.tools(server))
        : UNSAVED,
  };
  const failed = (why: string | null): boolean => {
    setNotice(why === null ? null : { words: why, tone: "error" });
    return why !== null;
  };
  const signIn = useMcpSignIn(calls, failed, read);
  const signOut = async (server: string): Promise<void> => {
    signIn.cancelFor(server);
    setBusy(server);
    failed(noticeOf(await calls.signOut(server)));
    setBusy(null);
    await read();
  };
  const remove = async (server: string): Promise<void> => {
    signIn.cancelFor(server);
    setNotice(
      await state.save(
        setting,
        own.filter((one) => nameOf(one) !== server),
      ),
    );
  };
  const saved = async (next: readonly Json[]): Promise<Notice | null> => {
    const told = await state.save(setting, mcpProxyServersRead(next));
    if (told === null) close();
    return told;
  };
  const keep = async (
    server: McpProxyServer,
    secret: string,
  ): Promise<string | null> => {
    signIn.cancelFor(server.name);
    const { name, url } = server;
    const why = noticeOf(
      await calls.keep(name, secret.trim(), { url, signIn: server.signIn }),
    );
    await read();
    return why;
  };
  const withSecret: ItemExtra = {
    after: ["signIn", "callback"],
    drawn: (item, tried) =>
      brings(item) ? (
        <SecretField
          value={secret}
          said={tried && secret.trim() === "" ? NO_SECRET_TYPED : null}
          onChange={setSecret}
        />
      ) : null,
    refusal: (item) =>
      brings(item) && secret.trim() === "" ? NO_SECRET_TYPED : null,
  };
  const entry = (name: string | null) => {
    if (control.kind !== "list") return null;
    const start =
      name === null ? control.starts : own.find((one) => nameOf(one) === name);
    if (!isRecord(start)) return null;
    const hasClient = brings(start);
    const draft = hasClient
      ? start
      : {
          ...start,
          signIn: {
            kind: "registers",
            clientId: "",
            callback: MCP_PROXY_REDIRECT_URL,
          },
        };
    const save = async (server: Json) => {
      if (name !== null) signIn.cancelFor(name);
      const next =
        name === null
          ? [...own, server]
          : own.map((one) => (nameOf(one) === name ? server : one));
      if (hasClient || !brings(server)) return saved(next);
      const result = await state.saveResult(setting, mcpProxyServersRead(next));
      if (result.kind === "cancelled") return null;
      if (result.kind === "notice") return result.notice;
      close();
      const [target] = mcpProxyServersIn([server]);
      if (target) failed(await keep(target, secret));
      return null;
    };
    return (
      <ItemEntry
        label={name ?? "New MCP server"}
        fields={control.fields}
        fixed={name === null ? NOTHING_FIXED : NAMED}
        start={draft}
        extra={hasClient ? NO_EXTRA : withSecret}
        offers={offers}
        onSave={save}
        onCancel={close}
        kept={entryKept(name === null ? ADDING : { kind: "editing", at: name })}
      />
    );
  };
  return (
    <div
      ref={root}
      data-setting={setting.id}
      data-mcp-proxy-servers={calls.machine}
    >
      <Records
        name={setting.label}
        mark={null}
        head={
          opened.kind === "adding" ? null : (
            <Opener name="add">
              <Press
                kind="quiet"
                icon="plus"
                onClick={() => open({ kind: "adding" })}
              >
                Add a server
              </Press>
            </Opener>
          )
        }
        rows={(rows.kind === "read" ? rows.rows : []).map((row) => (
          <RecordLine
            key={row.name}
            marks={{
              "data-mcp-proxy-server": row.name,
              "data-mcp-proxy-signed-in": row.signedIn ? "yes" : "no",
            }}
            busy={
              busy === row.name ||
              (signIn.busy &&
                signIn.flow.kind !== "idle" &&
                signIn.flow.server === row.name)
            }
            title={<span className="font-mono">{row.name}</span>}
            from={null}
            facts={
              row.signedIn ? (
                <Status tone="fine" words="signed in" />
              ) : (
                <Status tone="needs" words="signed out" />
              )
            }
            ends={
              <ServerEnds
                row={row}
                signIn={signIn}
                onSignOut={() => void signOut(row.name)}
                onEdit={() => {
                  signIn.cancelFor(row.name);
                  open({ kind: "editing", at: row.name });
                }}
                onRemove={() => void remove(row.name)}
              />
            }
            under={
              <>
                <span className={cx(MARK, "break-words")}>{row.url}</span>
                {row.pinned.length === 0 ? null : (
                  <span
                    className={cx(MARK, "break-words")}
                  >{`pinned ${row.pinned.join(", ")}`}</span>
                )}
                {row.signIn.kind === "brought" ? (
                  <span
                    className={cx(MARK, "break-words")}
                  >{`client ${row.signIn.clientId}, lands on ${row.signIn.callback}`}</span>
                ) : null}
                {row.secret.kind === "unasked" ? null : (
                  <SecretLine
                    key={JSON.stringify([calls.machine, row.url, row.signIn])}
                    secret={row.secret}
                    onKeep={(typed) => keep(row, typed)}
                  />
                )}
                {signIn.landing(row.name)}
                {opened.kind === "editing" && opened.at === row.name
                  ? entry(row.name)
                  : null}
              </>
            }
          />
        ))}
        empty={emptyWords[rows.kind]}
      />
      {rows.kind === "refused" ? (
        <p role="alert" className="m-0 py-1 row-inset-3 text-meta text-red">
          {rows.why}
        </p>
      ) : null}
      <Note notice={notice ?? state.notes.get(setting.id) ?? null} />
      {opened.kind === "adding" ? entry(null) : null}
    </div>
  );
}
