import { useId, useState } from "react";

import type {
  Call,
  Refused,
  Waits,
} from "../../../../../../packages/client/src/index";
import {
  type RetryOffer,
  type QuotaSnapshot,
  CREDENTIAL_WORDS,
  limitKindWords,
  OWN_SIGN_IN_WORDS,
  type AccountRow,
  type AccountSpent,
  type Answer,
  type DailyReset,
  type ProgramAccounts,
  type ProgramName,
  type SignInAccount,
  type SignInStanding,
  type SignInStarted,
  type SignInUnderWay,
  type SignsIn,
} from "../../../../../../packages/protocol/src/index";
import { TimeOfDay } from "../../../kit/time-field";
import { SecretEntry } from "../../../kit/secret-entry";
import { FIELD } from "../../../kit/field";
import { cx } from "../../../kit/icons";
import { FOCUS_RING, Press, ROW_PRESS, TYPED } from "../../../kit/primitives";
import { ComboboxFace, type HeldPress } from "./combobox-face";
import { IN_THE_WINDOW, OverlaysIn } from "../../place";
import { savedNoticeOf } from "../../../outcome";
import { instantWords, type ViewerClock } from "../../../transcript/turn-time";
import { LeadLine, Note } from "../../../settings/note";
import { ROW_LINE, SUB } from "../../../settings/row";
import { StatusRow, type RowStatus } from "../../../settings/status-row";
import { RowLabel, subLine } from "../../../settings/row-label";
import { ProgramMark } from "../../../kit/program-mark";
import type { StatusTone } from "../../../kit/status";
import { MenuButton, menuGroups, type MenuItem } from "../../../kit/menu";
import { useAccounts } from "./use-accounts";
import {
  SignInPanel,
  SignInPress,
  useSignIn,
  type SignInWhere,
} from "../../../settings/sign-in";
import { GlyphPress } from "../../../kit/glyph-press";

export type AccountCalls = {
  readonly addKey?: (
    program: ProgramName,
    name: string,
    key: string,
    endpoint: string,
  ) => Promise<Answer | Refused | Waits>;
  readonly list: () => Promise<readonly ProgramAccounts[] | Refused | Waits>;
  readonly add: (
    program: ProgramName,
    name: string,
  ) => Promise<Answer | Refused | Waits>;
  readonly remove: (
    program: ProgramName,
    name: string,
  ) => Promise<Answer | Refused | Waits>;
  readonly retryable: () => Promise<readonly RetryOffer[] | Refused | Waits>;
  readonly retry: (
    program: ProgramName,
    account: SignInAccount,
    spent: QuotaSnapshot,
  ) => Promise<Answer | Refused | Waits>;
  readonly schedule: (
    program: ProgramName,
    name: string,
    reset: DailyReset | null,
  ) => Promise<Answer | Refused | Waits>;
  readonly signIn: (
    program: ProgramName,
    account: SignInAccount,
  ) => Promise<SignInStarted | Refused | Waits>;
  readonly finishSignIn: (
    key: string,
    code: string,
  ) => Promise<SignInStanding | Refused | Waits>;
  readonly signInStatus: (
    key: string,
  ) => Promise<SignInStanding | Refused | Waits>;
  readonly cancelSignIn: (
    key: string,
  ) => Promise<SignInStanding | Refused | Waits>;
};

export const accountCalls = (call: Call, machine: string): AccountCalls => ({
  list: () => call("accounts.list", { machine }),
  addKey: (program, name, key, endpoint) =>
    call("accounts.addKey", { machine, program, name, key, endpoint }),
  add: (program, name) => call("accounts.add", { machine, program, name }),
  remove: (program, name) =>
    call("accounts.remove", { machine, program, name }),
  retryable: () => call("accounts.retryable", { machine }),
  retry: (program, account, spent) =>
    call("accounts.retry", { machine, program, account, spent }),
  schedule: (program, name, reset) =>
    call("accounts.schedule", { machine, program, name, reset }),
  signIn: (program, account) =>
    call("accounts.signIn.begin", { machine, program, account }),
  finishSignIn: (key, code) =>
    call("accounts.signIn.complete", { machine, key, code }),
  signInStatus: (key) => call("accounts.signIn.status", { machine, key }),
  cancelSignIn: (key) => call("accounts.signIn.cancel", { machine, key }),
});

const SIGNED_OUT = "signed_out";

const STATE_WORDS = {
  signedIn: "signed in",
  signedOut: "signed out",
  unknown: "unknown",
} as const;

const STATE_TONES: Readonly<Record<keyof typeof STATE_WORDS, StatusTone>> = {
  signedIn: "fine",
  signedOut: "waits",
  unknown: "off",
};

type Clock = { readonly now: number; readonly viewer: ViewerClock };

export const spentWords = (
  spent: AccountSpent,
  clock: Clock,
): string | null => {
  if (spent.window === SIGNED_OUT) return null;
  const frees =
    spent.until === null
      ? "no end known"
      : `frees at ${instantWords(Date.parse(spent.until), clock.now, clock.viewer)}`;
  return [limitKindWords(spent.window, spent.reason), frees].join(" · ");
};

const spentStatus = (spent: AccountSpent): RowStatus =>
  spent.window === SIGNED_OUT
    ? { tone: STATE_TONES.signedOut, words: STATE_WORDS.signedOut }
    : { tone: "warn", words: spent.reason ?? "limit reached" };

const troubleOf = (row: AccountRow): readonly RowStatus[] => {
  if (row.spent !== null) return [spentStatus(row.spent)];
  return row.kind === "home" && row.state === "signedOut"
    ? [{ tone: STATE_TONES.signedOut, words: STATE_WORDS.signedOut }]
    : [];
};

const holdsAny = (row: AccountRow): boolean =>
  row.kind !== "own" || row.spent !== null;

const limitedWords = (count: number): string =>
  count === 1 ? "1 at its limit" : `${count} at their limit`;

const troubleStanding = (rows: readonly AccountRow[]): RowStatus | null => {
  const troubles = rows.flatMap(troubleOf);
  const [first] = troubles;
  if (first === undefined) return null;
  if (rows.filter(holdsAny).length === 1) return first;
  const signedOut = troubles.filter((one) => one.tone === "waits").length;
  return signedOut > 0
    ? {
        tone: STATE_TONES.signedOut,
        words: `${signedOut} ${STATE_WORDS.signedOut}`,
      }
    : { tone: "warn", words: limitedWords(troubles.length) };
};

const programStanding = (rows: readonly AccountRow[]): RowStatus | null => {
  const trouble = troubleStanding(rows);
  if (trouble !== null) return trouble;
  if (rows.some((row) => row.kind === "home" && row.state === "signedIn"))
    return { tone: STATE_TONES.signedIn, words: STATE_WORDS.signedIn };
  if (rows.some((row) => row.kind === "home"))
    return { tone: STATE_TONES.unknown, words: STATE_WORDS.unknown };
  return rows.some((row) => row.kind === "tag")
    ? { tone: "fine", words: "ready" }
    : null;
};

const UNDER_NAME = "row-inset-5.5";

const OWN_ONLY = "Runs on the machine's own sign-in";

const namesOf = (accounts: ProgramAccounts): string => {
  const names = accounts.accounts.flatMap((row) =>
    row.kind === "own"
      ? []
      : [accounts.keys?.find((k) => k.tag === row.name)?.label ?? row.name],
  );
  return names.length === 0 ? OWN_ONLY : names.join(" · ");
};

const standing = (
  spent: AccountSpent | null,
  state: keyof typeof STATE_WORDS | null,
): RowStatus | null => {
  if (spent !== null) return spentStatus(spent);
  return state === null
    ? null
    : { tone: STATE_TONES[state], words: STATE_WORDS[state] };
};

const resetWords = (reset: DailyReset | null): string =>
  reset === null ? "Set daily reset" : `Resets daily ${reset.at} ${reset.zone}`;

const resetLine = (reset: DailyReset | null): string | null =>
  reset === null ? null : `resets daily ${reset.at} ${reset.zone}`;

type Draft = { readonly at: string; readonly zone: string };

const INPUT = cx(
  "h-6 min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink placeholder:text-faint",
  FOCUS_RING,
);

function ZonePick({
  name,
  zone,
  onPick,
}: {
  readonly name: string;
  readonly zone: string;
  readonly onPick: (zone: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const close = {
    word: "Close",
    sentence: `Keep ${zone} as the zone ${name} resets in.`,
    act: () => setOpen(false),
  };
  const pick = (one: string): HeldPress => ({
    glyph: "clock",
    press: {
      word: one,
      sentence: `Reset ${name} daily in ${one}.`,
      act: () => {
        onPick(one);
        setOpen(false);
      },
    },
  });
  return (
    <>
      <span className="text-meta text-muted">in</span>
      <Press kind="quiet" icon="clock" onClick={() => setOpen(true)}>
        {zone}
      </Press>
      {open ? (
        <OverlaysIn place={IN_THE_WINDOW}>
          <ComboboxFace
            name={`The zone ${name} resets in`}
            close={close}
            presses={[
              "UTC",
              ...Intl.supportedValuesOf("timeZone").filter(
                (one) => one !== "UTC",
              ),
            ].map(pick)}
          />
        </OverlaysIn>
      ) : null}
    </>
  );
}

function Schedule({
  name,
  reset,
  onSave,
  onCancel,
}: {
  readonly name: string;
  readonly reset: DailyReset | null;
  readonly onSave: (reset: DailyReset | null) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    at: reset?.at ?? "00:00",
    zone: reset?.zone ?? "UTC",
  });
  return (
    <div
      data-account-schedule=""
      className="flex flex-wrap items-center gap-2 py-1 pl-[22px]"
    >
      <span className="text-meta text-muted">Budget resets daily at</span>
      <TimeOfDay
        label={`${name} resets daily at`}
        value={draft.at}
        onSet={(at) => setDraft({ ...draft, at })}
      />
      <ZonePick
        name={name}
        zone={draft.zone}
        onPick={(zone) => setDraft({ ...draft, zone })}
      />
      <Press
        kind="quiet"
        icon="check"
        onClick={() => onSave({ at: draft.at.trim(), zone: draft.zone.trim() })}
      >
        Save
      </Press>
      {reset === null ? null : (
        <Press kind="ghost" icon="undo" onClick={() => onSave(null)}>
          No daily reset
        </Press>
      )}
      <GlyphPress
        glyph="x"
        words={`Cancel the daily reset of ${name}`}
        keys={null}
        look="row"
        current={false}
        disabled={false}
        onPress={onCancel}
      />
    </div>
  );
}

function AddForm({
  program,
  kind,
  onAdd,
  onClose,
}: {
  readonly program: string;
  readonly kind: string;
  readonly onAdd: (name: string) => Promise<string | null>;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const close = (): void => {
    setWhy(null);
    onClose();
  };
  const add = async (): Promise<void> => {
    const typed = name.trim();
    if (typed === "") return;
    const refused = await onAdd(typed);
    if (refused === null) return close();
    setWhy(refused);
  };
  return (
    <div className={UNDER_NAME}>
      <div className={ROW_LINE}>
        <input
          type="text"
          {...TYPED}
          aria-label={`New ${program} ${kind} name`}
          placeholder={`${kind} name`}
          autoFocus
          value={name}
          className={cx(INPUT, "w-[180px]")}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              void add();
            if (event.key === "Escape") close();
          }}
        />
        <Press kind="quiet" icon="check" onClick={() => void add()}>
          Add
        </Press>
        <GlyphPress
          glyph="x"
          words={`Cancel the new ${program} ${kind}`}
          keys={null}
          look="row"
          current={false}
          disabled={false}
          onPress={close}
        />
      </div>
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
    </div>
  );
}

type Signable = Exclude<AccountRow, { readonly kind: "tag" }>;

const signedOutBy = (spent: AccountSpent | null): boolean =>
  spent !== null && spent.window === SIGNED_OUT;

const offersSignIn = (row: Signable): boolean =>
  row.kind === "own"
    ? signedOutBy(row.spent)
    : row.state !== "signedIn" || signedOutBy(row.spent);

const signInAccountOf = (row: Signable): SignInAccount =>
  row.kind === "own" ? { kind: "own" } : { kind: "home", name: row.name };

const sameSignIn = (one: SignInAccount, other: SignInAccount): boolean =>
  one.kind === "own"
    ? other.kind === "own"
    : other.kind === "home" && other.name === one.name;

export type AccountsWhere = SignInWhere;

const placeName = (where: AccountsWhere): string =>
  where.kind === "here" ? "This machine" : where.name;

type Act = (
  call: () => Promise<Answer | Refused | Waits>,
) => Promise<string | null>;

type Signs = {
  readonly retries: readonly RetryOffer[];
  readonly shown: string;
  readonly signsIn: SignsIn;
  readonly underWay: readonly SignInUnderWay[];
  readonly where: AccountsWhere;
};

const removeItem = (act: () => void): MenuItem => ({
  kind: "danger",
  label: "Remove",
  icon: "trash",
  onSelect: act,
});

function More({
  name,
  items,
}: {
  readonly name: string;
  readonly items: readonly MenuItem[][];
}) {
  return (
    <MenuButton
      items={menuGroups(...items)}
      label={`More for ${name}`}
      width={240}
      disabled={false}
    />
  );
}

function Account({
  row,
  program,
  signs,
  clock,
  calls,
  act,
  reread,
}: {
  readonly row: AccountRow;
  readonly program: ProgramName;
  readonly signs: Signs;
  readonly clock: Clock;
  readonly calls: AccountCalls;
  readonly act: Act;
  readonly reread: () => Promise<void>;
}) {
  const spent = row.spent === null ? null : spentWords(row.spent, clock);
  if (row.kind === "tag")
    return (
      <TagAccount
        row={row}
        program={program}
        spent={spent}
        calls={calls}
        act={act}
      />
    );
  const underWay =
    signs.underWay.find((one) =>
      sameSignIn(one.account, signInAccountOf(row)),
    ) ?? null;
  return (
    <SignableAccount
      row={row}
      program={program}
      signs={signs}
      underWay={underWay}
      spent={spent}
      calls={calls}
      act={act}
      reread={reread}
    />
  );
}

function UpdateFirst({ where }: { readonly where: AccountsWhere }) {
  return (
    <p className="m-0 py-1 text-meta text-muted">{`${placeName(where)} must be updated before this account can be signed in from here.`}</p>
  );
}

function SignableAccount({
  row,
  program,
  signs,
  underWay,
  spent,
  calls,
  act,
  reread,
}: {
  readonly row: Signable;
  readonly program: ProgramName;
  readonly signs: Signs;
  readonly underWay: SignInUnderWay | null;
  readonly spent: string | null;
  readonly calls: AccountCalls;
  readonly act: Act;
  readonly reread: () => Promise<void>;
}) {
  const account = signInAccountOf(row);
  const { signing, begin, finish, cancel } = useSignIn(
    {
      begin: () => calls.signIn(program, account),
      finish: calls.finishSignIn,
      status: calls.signInStatus,
      cancel: calls.cancelSignIn,
    },
    underWay,
    { kind: "own", signedIn: reread },
  );
  const held = signs.retries.find(
    ({ account: candidate, spent }) =>
      sameSignIn(candidate, account) &&
      row.spent !== null &&
      spent.window === row.spent.window &&
      spent.until === row.spent.until &&
      spent.reason === row.spent.reason,
  )?.spent;
  const retry: MenuItem[] =
    held !== undefined
      ? [
          {
            kind: "glyph",
            label: "Retry account",
            icon: "retry",
            onSelect: () => void act(() => calls.retry(program, account, held)),
          },
        ]
      : [];
  const mayBeOut = offersSignIn(row);
  const resting = signing.kind === "idle" || signing.kind === "refused";
  const press =
    signs.signsIn === "here" && mayBeOut && resting ? (
      <SignInPress onPress={() => void begin()} />
    ) : null;
  const updateFirst =
    signs.signsIn === "afterUpdate" && mayBeOut ? (
      <UpdateFirst where={signs.where} />
    ) : null;
  const panel = (
    <SignInPanel
      shown={signs.shown}
      signing={signing}
      where={signs.where}
      onFinish={(started, code) => void finish(started, code)}
      onStartOver={() => void begin()}
      onCancel={() => void cancel()}
    />
  );
  const under =
    signing.kind === "idle" && updateFirst === null ? null : (
      <>
        {updateFirst}
        {panel}
      </>
    );
  if (row.kind === "own")
    return (
      <StatusRow
        marks={{ "data-account-row": `${program}/own` }}
        title={<RowLabel label={OWN_SIGN_IN_WORDS} sub={spent} />}
        status={standing(row.spent, null)}
        press={press}
        more={
          retry.length ? (
            <More name={OWN_SIGN_IN_WORDS} items={[retry]} />
          ) : null
        }
        under={under}
      />
    );
  return (
    <StatusRow
      marks={{ "data-account-row": `${program}/${row.name}` }}
      title={
        <RowLabel
          label={row.name}
          sub={subLine([CREDENTIAL_WORDS.home, spent])}
        />
      }
      status={standing(row.spent, row.state)}
      press={press}
      more={
        <More
          name={row.name}
          items={[
            retry,
            [{ kind: "note", label: row.home }],
            [removeItem(() => void act(() => calls.remove(program, row.name)))],
          ]}
        />
      }
      under={under}
    />
  );
}

function TagAccount({
  row,
  program,
  spent,
  calls,
  act,
}: {
  readonly row: Extract<AccountRow, { readonly kind: "tag" }>;
  readonly program: ProgramName;
  readonly spent: string | null;
  readonly calls: AccountCalls;
  readonly act: Act;
}) {
  const [scheduling, setScheduling] = useState(false);
  const scheduled = async (reset: DailyReset | null): Promise<void> => {
    if ((await act(() => calls.schedule(program, row.name, reset))) === null)
      setScheduling(false);
  };
  return (
    <StatusRow
      marks={{ "data-account-row": `${program}/${row.name}` }}
      title={
        <RowLabel
          label={row.name}
          sub={subLine([CREDENTIAL_WORDS.tag, resetLine(row.reset), spent])}
        />
      }
      status={standing(row.spent, null)}
      press={null}
      more={
        <More
          name={row.name}
          items={[
            [
              {
                kind: "glyph",
                label: resetWords(row.reset),
                icon: "clock",
                onSelect: () => setScheduling(true),
              },
            ],
            [removeItem(() => void act(() => calls.remove(program, row.name)))],
          ]}
        />
      }
      under={
        scheduling ? (
          <Schedule
            name={row.name}
            reset={row.reset}
            onSave={(reset) => void scheduled(reset)}
            onCancel={() => setScheduling(false)}
          />
        ) : null
      }
    />
  );
}

const shownRow =
  (accounts: ProgramAccounts) =>
  (row: AccountRow): boolean =>
    row.kind !== "own" ||
    row.spent !== null ||
    accounts.underWay.some((one) => one.account.kind === "own");

function ProgramHead({
  accounts,
  on,
  open,
  list,
  onOpen,
  items,
}: {
  readonly accounts: ProgramAccounts;
  readonly on: string | null;
  readonly open: boolean | null;
  readonly list: string;
  readonly onOpen: () => void;
  readonly items: readonly MenuItem[];
}) {
  const head = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <ProgramMark kind={accounts.adapter} size={14} />
        <span data-row-label="" className="min-w-0 break-words font-semibold">
          {accounts.shown}
        </span>
      </span>
      <span
        data-row-sub=""
        className={cx(SUB, "pl-[22px] [overflow-wrap:anywhere]")}
      >
        {subLine([namesOf(accounts), on === null ? null : `on ${on}`])}
      </span>
    </>
  );
  return (
    <StatusRow
      marks={{ "data-program-row": accounts.program }}
      title={
        open === null ? (
          <span className="flex min-w-0 flex-1 flex-col">{head}</span>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={list}
            className={cx(ROW_PRESS, "-my-1 flex min-w-0 flex-1 flex-col")}
            onClick={onOpen}
          >
            {head}
          </button>
        )
      }
      status={programStanding(accounts.accounts)}
      under={null}
      press={null}
      more={
        items.length === 0 ? null : (
          <More name={accounts.shown} items={[[...items]]} />
        )
      }
    />
  );
}

function AddKey({
  program,
  add,
  reread,
}: {
  readonly program: ProgramName;
  readonly add: NonNullable<AccountCalls["addKey"]>;
  readonly reread: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setEditing(false);
    setName("");
    setEndpoint("");
    setWhy(null);
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 py-2 row-inset">
      {!editing ? (
        <Press kind="quiet" icon="key" onClick={() => setEditing(true)}>
          Add API key
        </Press>
      ) : (
        <>
          <label className="flex w-full min-w-0 flex-col gap-1 text-meta">
            Provider name
            <input
              {...TYPED}
              className={FIELD}
              maxLength={64}
              placeholder="Anthropic API"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex w-full min-w-0 flex-col gap-1 text-meta">
            Endpoint
            <input
              {...TYPED}
              className={FIELD}
              type="url"
              placeholder="https://api.anthropic.com"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
            />
          </label>
          <span className="text-meta text-muted">
            Use an Anthropic-compatible HTTPS endpoint. Leave blank for
            Anthropic.
          </span>
          {busy ? (
            <span role="status">Connecting…</span>
          ) : (
            <div className="w-full">
              <SecretEntry
                label="API key"
                onCancel={close}
                onSave={async (key) => {
                  setBusy(true);
                  try {
                    const issue = savedNoticeOf(
                      await add(
                        program,
                        name.trim() || "Anthropic API",
                        key,
                        endpoint.trim(),
                      ),
                    );
                    if (issue) {
                      setWhy(issue);
                      return;
                    }
                    close();
                    await reread();
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </div>
          )}
          {why && (
            <p className="m-0 text-meta text-red" role="alert">
              {why}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Program({
  accounts,
  on,
  where,
  clock,
  calls,
  reread,
}: {
  readonly accounts: ProgramAccounts & {
    readonly retries: readonly RetryOffer[];
  };
  readonly on: string | null;
  readonly where: AccountsWhere;
  readonly clock: Clock;
  readonly calls: AccountCalls;
  readonly reread: () => Promise<void>;
}) {
  const list = useId();
  const [why, setWhy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(
    accounts.underWay.length > 0 || !!accounts.keys?.length,
  );
  const act = async (
    call: () => Promise<Answer | Refused | Waits>,
  ): Promise<string | null> => {
    const refused = savedNoticeOf(await call());
    setWhy(refused);
    await reread();
    return refused;
  };
  const { program, shown, takes } = accounts;
  const rows = accounts.accounts.filter(shownRow(accounts));
  const items: readonly MenuItem[] =
    takes === "none"
      ? []
      : [
          {
            kind: "glyph",
            label: `Add ${CREDENTIAL_WORDS[takes]}`,
            icon: "plus",
            onSelect: () => {
              setOpen(true);
              setAdding(true);
            },
          },
        ];
  return (
    <section aria-label={`${shown} accounts`} data-account-program={program}>
      <ProgramHead
        accounts={accounts}
        on={on}
        open={rows.length === 0 ? null : open}
        list={list}
        onOpen={() => setOpen(!open)}
        items={items}
      />
      {open && rows.length > 0 ? (
        <ul
          id={list}
          aria-label={shown}
          className="m-0 list-none p-0 [&>li>[data-account-row]]:row-inset-5.5"
        >
          {rows.map((row) => {
            const api =
              row.kind === "tag"
                ? accounts.keys?.find((k) => k.tag === row.name)
                : null;
            return (
              <li key={row.kind === "own" ? "own" : row.name} data-list-item="">
                {api ? (
                  <StatusRow
                    marks={{ "data-account-row": program + "/" + api.tag }}
                    title={
                      <RowLabel
                        label={api.label}
                        sub={"API key · " + api.endpoint}
                      />
                    }
                    status={standing(row.spent, null)}
                    press={null}
                    under={null}
                    more={
                      <More
                        name={api.label}
                        items={[
                          [
                            removeItem(
                              () =>
                                void act(() => calls.remove(program, api.tag)),
                            ),
                          ],
                        ]}
                      />
                    }
                  />
                ) : (
                  <Account
                    row={row}
                    program={program}
                    signs={{
                      shown,
                      retries: accounts.retries,
                      signsIn: accounts.signsIn,
                      underWay: accounts.underWay,
                      where,
                    }}
                    clock={clock}
                    calls={calls}
                    act={act}
                    reread={reread}
                  />
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {where.kind === "here" &&
      accounts.adapter === "claude-code" &&
      calls.addKey ? (
        <AddKey
          program={program}
          add={calls.addKey}
          reread={async () => {
            await reread();
            setOpen(true);
          }}
        />
      ) : null}
      {takes !== "none" && adding ? (
        <AddForm
          program={shown}
          kind={CREDENTIAL_WORDS[takes]}
          onAdd={async (name) => {
            const refused = savedNoticeOf(await calls.add(program, name));
            if (refused === null) await reread();
            return refused;
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}
      <div className={UNDER_NAME}>
        <Note notice={why === null ? null : { words: why, tone: "error" }} />
      </div>
    </section>
  );
}

export function AccountsSection({
  calls,
  machine,
  on,
  where,
  now,
  viewer,
}: {
  readonly calls: AccountCalls;
  readonly machine: string;
  readonly on: string | null;
  readonly where: AccountsWhere;
  readonly now: number;
  readonly viewer: ViewerClock;
}) {
  const { listing, read } = useAccounts(calls);
  return (
    <section aria-label="Accounts" data-accounts={machine}>
      {listing.kind === "reading" ? (
        <LeadLine words="Reading the accounts." tone="quiet" />
      ) : null}
      {listing.kind === "refused" ? (
        <LeadLine words={listing.why} tone="error" />
      ) : null}
      {listing.kind === "read" && listing.programs.length === 0 ? (
        <p className="m-0 py-3 text-meta text-muted">
          No program here takes an account yet. Add one that does, such as
          Claude Code, under Programs, and its accounts show here.
        </p>
      ) : null}
      {listing.kind === "read"
        ? listing.programs.map((accounts) => (
            <Program
              key={accounts.program}
              accounts={accounts}
              on={on}
              where={where}
              clock={{ now, viewer }}
              calls={calls}
              reread={read}
            />
          ))
        : null}
    </section>
  );
}
