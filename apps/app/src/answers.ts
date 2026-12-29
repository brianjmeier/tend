import {
  isRefused,
  isWaits,
  type Call,
  type Called,
  type Refused,
  type Waits,
} from "../../../packages/client/src/index";
import {
  isRecord,
  leftOf,
  REPOSITORY,
  startedBy,
  type AgainAnswer,
  type ArchivedLine,
  type DaemonReport,
  type MachineResources,
  type ListedSetting,
  type MachineLink,
  type TendyId,
} from "../../../packages/protocol/src/index";
import {
  openFieldsOf,
  type OpenFields,
  type PressShown,
} from "../../../packages/view/src/index";
import type { Answer } from "../../../packages/protocol/src/index";
import type {
  Answering,
  Answers,
  ArchiveAnswer,
  ArchivedAnswer,
  ChangeAnswer,
  CommentAnswer,
  LinksAnswer,
  PressAnswer,
  ReportAnswer,
  ResourcesAnswer,
  RepositoryAnswer,
  SayAnswer,
  SettingsAnswer,
  TellAnswer,
} from "./descriptions/acts";
import { foldersListed } from "./kit/folder-picker";
import { asked, FAILED } from "./asked";
import { outcomeOf, savedNoticeOf } from "./outcome";
import {
  DELETE_REFUSED,
  noticeOr,
  READ_FAILED,
  RESTORE_REFUSED,
} from "./archive/restore";

const GIVE_UP_REFUSED = "Tend could not give up this worktree.";

const unreadWords = (tool: string, why: string): string =>
  `The daemon that hosts this board could not say what ${tool}'s fields take, so this press cannot be filled in: ${why}`;

const pressAnswerOf = (
  called: Called<"boards.press"> | Called<"resources.press">,
): PressAnswer => {
  if (isRefused(called)) return { kind: "refused", words: called.why };
  if (isWaits(called))
    return {
      kind: "refused",
      words: `It waits until ${called.machine} can be reached, and did not run.`,
    };
  if (called.kind === "refused")
    return { kind: "refused", words: called.refusal.why };
  if (called.kind === "queued")
    return { kind: "waits", waitsFor: called.condition.waitsFor };
  return { kind: "ran" };
};

const boardAnswerOf = (
  called: Called<"boards.press">,
): Answers["pressBoard"] => {
  if (isRefused(called) || isWaits(called) || called.kind !== "done")
    return pressAnswerOf(called);
  const detail = called.done.detail;
  if (
    isRecord(detail) &&
    typeof detail.title === "string" &&
    detail.title.trim() &&
    typeof detail.text === "string"
  )
    return { kind: "detail", title: detail.title, text: detail.text };
  const tendy = startedBy(called);
  return tendy === null ? { kind: "ran" } : { kind: "started", tendy };
};

const againOf = (called: Called<"boards.again">): AgainAnswer => {
  if (isRefused(called)) return { kind: "refused", words: called.why };
  if (isWaits(called))
    return {
      kind: "refused",
      words: `It waits until ${called.machine} can be reached, and was not read.`,
    };
  return called;
};

const fieldsOf = (
  press: PressShown,
  read: Called<"boards.fields">,
): OpenFields => {
  if (isRefused(read))
    return { kind: "unread", words: unreadWords(press.tool, read.why) };
  if (isWaits(read))
    return {
      kind: "unread",
      words: unreadWords(
        press.tool,
        `it waits until ${read.machine} can be reached`,
      ),
    };
  return openFieldsOf(press, read);
};

const tellAnswerOf = (
  called: Called<"boards.tell">,
  words: string,
): TellAnswer => {
  if (isRefused(called)) return { kind: "refused", why: called.why };
  if (isWaits(called))
    return {
      kind: "refused",
      why: `It waits until ${called.machine} can be reached, and was not sent.`,
    };
  if (called.kind === "refused")
    return { kind: "refused", why: called.refusal.why };
  if (called.kind === "queued")
    return { kind: "waiting", words, waitsFor: called.condition.waitsFor };
  return { kind: "sent", words };
};

const repositoryAnswerOf = (
  called: Answer | Refused | Waits,
): RepositoryAnswer => {
  if (isWaits(called)) return { kind: "waits", machine: called.machine };
  const outcome = outcomeOf(called);
  if (outcome.kind === "refused") return { kind: "refused", why: outcome.why };
  if (outcome.kind !== "answer")
    return { kind: "queued", waitsFor: outcome.waitsFor };
  if (outcome.answer.kind === "refused")
    return { kind: "refused", why: outcome.answer.refusal.why };
  if (outcome.answer.kind === "queued")
    return { kind: "queued", waitsFor: outcome.answer.condition.waitsFor };
  return { kind: "set" };
};

const commentAnswerOf = <A>(called: A | Refused | Waits): CommentAnswer => {
  const outcome = outcomeOf(called);
  return outcome.kind === "refused"
    ? { kind: "refused", why: outcome.why }
    : { kind: "done" };
};

const sayAnswerOf = (called: Answer | Refused | Waits): SayAnswer => {
  const outcome = outcomeOf(called);
  if (outcome.kind === "refused") return { kind: "refused", why: outcome.why };
  if (outcome.kind === "waits")
    return { kind: "waits", waitsFor: outcome.waitsFor };
  if (outcome.answer.kind === "refused")
    return { kind: "refused", why: outcome.answer.refusal.why };
  if (outcome.answer.kind === "queued")
    return { kind: "waits", waitsFor: outcome.answer.condition.waitsFor };
  return { kind: "sent" };
};

const linksAnswerOf = (called: Called<"machines.links">): LinksAnswer => {
  const outcome = outcomeOf<readonly MachineLink[]>(called);
  return outcome.kind === "answer"
    ? { kind: "read", links: outcome.answer }
    : { kind: "unread" };
};

const reportAnswerOf = (called: Called<"daemon.report">): ReportAnswer => {
  const outcome = outcomeOf<DaemonReport>(called);
  return outcome.kind === "answer"
    ? { kind: "read", report: outcome.answer }
    : { kind: "refused", why: outcome.why };
};

// What a daemon calls a read whose link gave no answer, apart from one the machine refused.
const NO_ANSWER_OVER_THE_LINK = "machine";

const resourcesAnswerOf = (
  called: Called<"resources.read">,
): ResourcesAnswer => {
  const outcome = outcomeOf<MachineResources>(called);
  if (outcome.kind === "answer")
    return { kind: "read", resources: outcome.answer };
  return outcome.kind === "refused" && outcome.cause === NO_ANSWER_OVER_THE_LINK
    ? { kind: "unanswered" }
    : { kind: "refused", why: outcome.why };
};

const archiveAnswerOf = (called: Called<"tendies.archived">): ArchiveAnswer => {
  const outcome = outcomeOf<readonly ArchivedLine[]>(called);
  if (outcome.kind === "answer") return { kind: "read", lines: outcome.answer };
  return {
    kind: "refused",
    why: outcome.why.length > 0 ? outcome.why : READ_FAILED,
  };
};

const archivedAnswerOf = (
  called: Answer | Refused | Waits,
  fallback: string,
): ArchivedAnswer => {
  const why = noticeOr(called, fallback);
  return why === null ? { kind: "done" } : { kind: "refused", why };
};

export const settingsAnswerOf = (
  called: readonly ListedSetting[] | Refused | Waits,
): SettingsAnswer => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? { kind: "read", listed: outcome.answer }
    : { kind: "refused", why: outcome.why };
};

export const changeAnswerOf = (
  called: Answer | Refused | Waits,
): ChangeAnswer => {
  if (isWaits(called)) return { kind: "waits", machine: called.machine };
  const why = savedNoticeOf(called);
  if (why !== null) return { kind: "refused", why };
  const left = isRefused(called) ? null : leftOf(called);
  return left === null ? { kind: "done" } : { kind: "doneLeaving", left };
};

const unreadSettings = (why: string): SettingsAnswer => ({
  kind: "refused",
  why: `${FAILED}: ${why}`,
});

type Writing = Map<
  TendyId,
  {
    readonly answer: Promise<SayAnswer>;
    readonly again: () => Promise<SayAnswer>;
  }
>;

const answering = (call: Call, writing: Writing): Answering => ({
  pressBoard: ({ on, press, input }) =>
    asked(
      () =>
        call("boards.press", {
          board: on.board,
          region: on.region,
          at: press.at,
          label: press.label,
          tool: press.tool,
          input,
        }),
      boardAnswerOf,
      (why) => ({
        kind: "refused",
        words: `This press failed before the daemon answered: ${why}`,
      }),
    ),
  readFields: ({ on, press }) =>
    asked(
      () => call("boards.fields", { board: on.board, tool: press.tool }),
      (read) => fieldsOf(press, read),
      (why) => ({
        kind: "unread",
        words: unreadWords(press.tool, `${FAILED}: ${why}`),
      }),
    ),
  tellBoard: ({ on, words }) =>
    asked(
      () => call("boards.tell", { board: on.board, region: on.region, words }),
      (called) => tellAnswerOf(called, words),
      (why) => ({
        kind: "refused",
        why: `The page's words failed before the daemon answered: ${why}`,
      }),
    ),
  setRepository: ({ garden, value }) =>
    asked(
      () =>
        call("settings.write", {
          tendy: garden,
          id: REPOSITORY,
          path: [],
          value,
        }),
      repositoryAnswerOf,
      (why) => ({
        kind: "refused",
        why: `The repository was not set: ${FAILED}: ${why}`,
      }),
    ),
  browseFolders: ({ garden, at }) =>
    foldersListed(call, { kind: "garden", garden }, at),
  replyComment: ({ thread, body }) =>
    asked(
      () => call("comments.reply", { thread, body }),
      commentAnswerOf,
      (why) => ({
        kind: "refused",
        why: `The reply was not sent: ${FAILED}: ${why}`,
      }),
    ),
  deleteComment: ({ thread }) =>
    asked(
      () => call("comments.delete", { thread }),
      commentAnswerOf,
      (why) => ({
        kind: "refused",
        why: `The comment was not deleted: ${FAILED}: ${why}`,
      }),
    ),
  clearComments: ({ tendy }) =>
    asked(
      () => call("comments.clear", { tendy }),
      commentAnswerOf,
      (why) => ({
        kind: "refused",
        why: `The resolved comments were not cleared: ${FAILED}: ${why}`,
      }),
    ),
  resolveComment: ({ thread, resolved }) =>
    asked(
      () => call("comments.resolve", { thread, resolved }),
      commentAnswerOf,
      (why) => ({
        kind: "refused",
        why: `The thread was not ${resolved ? "resolved" : "reopened"}: ${FAILED}: ${why}`,
      }),
    ),
  sayTo: ({ tendy, words, id, goes }) =>
    asked(
      () =>
        call("tendies.say", {
          tendy,
          words,
          id,
          goes,
          files: [],
          pointed: [],
        }),
      sayAnswerOf,
      (why) => ({
        kind: "refused",
        why: `Your line was not sent: ${FAILED}: ${why}`,
      }),
    ),
  writeCard: ({ tendy, name, title, statements }) => {
    const again = (): Promise<SayAnswer> => {
      const before = writing.get(tendy)?.answer;
      const answer = asked(
        async () => {
          await before;
          return call("tendies.card", { tendy, name, title, statements });
        },
        sayAnswerOf,
        (why): SayAnswer => ({
          kind: "refused",
          why: `It was not kept: ${FAILED}: ${why}`,
        }),
      );
      writing.set(tendy, { answer, again });
      return answer;
    };
    return again();
  },
  beginTendy: async ({ tendy }) => {
    // It begins on what its card says, so what was written last has to be there first.
    // More may be written each time it waits.
    for (;;) {
      const last = writing.get(tendy);
      const kept = await last?.answer;
      if (writing.get(tendy) !== last) continue;
      if (last === undefined || kept?.kind !== "refused") break;
      const trying = last.again();
      const tried = writing.get(tendy);
      const again = await trying;
      if (again.kind === "refused" && writing.get(tendy) === tried)
        return again;
    }
    return asked(
      () => call("tendies.begin", { tendy, brief: "" }),
      sayAnswerOf,
      (why) => ({
        kind: "refused",
        why: `It did not begin: ${FAILED}: ${why}`,
      }),
    );
  },
  readLinks: () =>
    asked(
      () => call("machines.links", {}),
      linksAnswerOf,
      () => ({ kind: "unread" }),
    ),
  readArchive: () => call("tendies.archived", {}).then(archiveAnswerOf),
  restoreTendy: ({ tendy }) =>
    call("tendies.restore", { tendy }).then((called) =>
      archivedAnswerOf(called, RESTORE_REFUSED),
    ),
  forgetTendy: ({ tendy }) =>
    call("tendies.forget", { tendy }).then((called) =>
      archivedAnswerOf(called, DELETE_REFUSED),
    ),
  readAgain: ({ on, source }) =>
    asked(
      () => call("boards.again", { board: on.board, source }),
      againOf,
      (why) => ({
        kind: "refused",
        words: `Again failed before the daemon answered: ${why}`,
      }),
    ),
  readResources: ({ machine, garden }) =>
    asked(
      () => call("resources.read", { machine, garden }),
      resourcesAnswerOf,
      (why) => ({ kind: "refused", why: `${FAILED}: ${why}` }),
    ),
  pressResource: ({ machine, garden, toolkit, label, tool, input }) =>
    asked(
      () =>
        call("resources.press", {
          machine,
          garden,
          toolkit,
          label,
          tool,
          input,
        }),
      pressAnswerOf,
      (why) => ({
        kind: "refused",
        words: `This press failed before the daemon answered: ${why}`,
      }),
    ),
  readReport: ({ machine }) =>
    asked(
      () => call("daemon.report", { machine }),
      reportAnswerOf,
      (why) => ({ kind: "refused", why: `${FAILED}: ${why}` }),
    ),
  boardLayout: ({ tendy, choice }) =>
    asked(
      () => call("boards.layout", { tendy, choice }),
      (called) => {
        if (isRefused(called))
          return {
            kind: "refused",
            why:
              called.kind === "unknown" || called.kind === "unwired"
                ? "Update Tend on the machine hosting this garden to check its layout."
                : called.why,
          };
        if (isWaits(called))
          return {
            kind: "refused",
            why: `Reconnect to ${called.machine} to check this garden’s layout.`,
          };
        return called;
      },
      (why) => ({
        kind: "refused",
        why: `Could not reach this garden. ${why}`,
      }),
    ),
  viewBoard: ({ garden, view }) =>
    asked(
      () => call("boards.view", { garden, view }),
      commentAnswerOf,
      (why) => ({ kind: "refused", why: `${FAILED}: ${why}` }),
    ),
  giveUpWorktree: ({ machine, owner, shown }) =>
    call("worktrees.giveUp", { machine, owner, shown }).then((called) =>
      archivedAnswerOf(called, GIVE_UP_REFUSED),
    ),
  readSettings: ({ garden }) =>
    garden === "home"
      ? asked(() => call("settings.list", {}), settingsAnswerOf, unreadSettings)
      : asked(
          () => call("tendies.settings", { tendy: garden }),
          settingsAnswerOf,
          unreadSettings,
        ),
  openWord: ({ garden, said }) =>
    asked(
      () => call("words.open", { garden, said }),
      (called) => {
        if (isRefused(called))
          return called.kind === "unknown" || called.kind === "unwired"
            ? { kind: "original" }
            : { kind: "failed", why: called.why };
        return isWaits(called)
          ? { kind: "failed", why: "The garden is offline." }
          : called;
      },
      () => ({ kind: "failed", why: "Could not reach the garden." }),
    ),
  pressWord: ({ garden, said, id, body }) =>
    asked(
      () => call("words.press", { garden, said, id, body }),
      pressAnswerOf,
      () => ({
        kind: "refused",
        words: "No confirmation arrived. Refresh before trying again.",
      }),
    ),
  findWords: ({ garden, texts }) =>
    asked(
      () => call("words.find", { garden, texts }),
      (called) => (isRefused(called) || isWaits(called) ? null : called),
      () => null,
    ),
  changeSettings: ({ garden, changes }) =>
    asked(
      () => call("settings.change", { garden, changes }),
      changeAnswerOf,
      (why) => ({ kind: "refused", why: `${FAILED}: ${why}` }),
    ),
});

export const answersOn = (call: Call): Answering => answering(call, new Map());
