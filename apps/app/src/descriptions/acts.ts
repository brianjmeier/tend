import type {
  DraftCard,
  AgainAnswer,
  ArchivedLine,
  BoardLayout,
  BoardView,
  LayoutRequest,
  DaemonReport,
  MachineResources,
  ResourcePress,
  ResourcesAsked,
  Goes,
  Json,
  ListedSetting,
  MachineLink,
  SayId,
  SettingChange,
  TypedChange,
  SourceBinding,
  ShownHolds,
  TendyId,
  ThreadId,
  WordAsked,
  WordOpened,
  WordPressed,
  WordsFound,
} from "../../../../packages/protocol/src/index";
import type { Ids } from "../../../../packages/world/src/index";
import type { FolderAnswer } from "../../../../packages/view/src/folder-picker";
import type {
  Act,
  OpenFields,
  PressedOn,
  PressShown,
} from "../../../../packages/view/src/index";

export type BoardResult =
  | { readonly kind: "started"; readonly tendy: TendyId }
  | { readonly kind: "detail"; readonly title: string; readonly text: string };

export type PressAnswer =
  | { readonly kind: "ran" }
  | { readonly kind: "waits"; readonly waitsFor: string }
  | { readonly kind: "refused"; readonly words: string };

export type TellAnswer =
  | { readonly kind: "sent"; readonly words: string }
  | {
      readonly kind: "waiting";
      readonly words: string;
      readonly waitsFor: string;
    }
  | { readonly kind: "refused"; readonly why: string };

export type RepositoryAnswer =
  | { readonly kind: "set" }
  | { readonly kind: "waits"; readonly machine: string }
  | { readonly kind: "queued"; readonly waitsFor: string }
  | { readonly kind: "refused"; readonly why: string };

export type SayAnswer =
  | { readonly kind: "sent" }
  | { readonly kind: "waits"; readonly waitsFor: string }
  | { readonly kind: "refused"; readonly why: string };

export type CommentAnswer =
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly why: string };

export type LinksAnswer =
  | { readonly kind: "read"; readonly links: readonly MachineLink[] }
  | { readonly kind: "unread" };

export type ArchiveAnswer =
  | { readonly kind: "read"; readonly lines: readonly ArchivedLine[] }
  | { readonly kind: "refused"; readonly why: string };

export type ArchivedAnswer =
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly why: string };

export type ReportAnswer =
  | { readonly kind: "read"; readonly report: DaemonReport }
  | { readonly kind: "refused"; readonly why: string };

export type ResourcesAnswer =
  | { readonly kind: "read"; readonly resources: MachineResources }
  | { readonly kind: "unanswered" }
  | { readonly kind: "refused"; readonly why: string };

export type SettingsOf = "home" | TendyId;

export type SettingsAnswer =
  | { readonly kind: "read"; readonly listed: readonly ListedSetting[] }
  | { readonly kind: "refused"; readonly why: string };

export type ChangeAnswer =
  | { readonly kind: "done" }
  /** Saved as well, with what it still leaves to do. */
  | { readonly kind: "doneLeaving"; readonly left: string }
  | { readonly kind: "waits"; readonly machine: string }
  | { readonly kind: "refused"; readonly why: string };

export type Answers = {
  readonly pressBoard: PressAnswer | BoardResult;
  readonly readFields: OpenFields;
  readonly tellBoard: TellAnswer;
  readonly setRepository: RepositoryAnswer;
  readonly browseFolders: FolderAnswer;
  readonly replyComment: CommentAnswer;
  readonly resolveComment: CommentAnswer;
  readonly deleteComment: CommentAnswer;
  readonly clearComments: CommentAnswer;
  readonly sayTo: SayAnswer;
  readonly beginTendy: SayAnswer;
  readonly writeCard: SayAnswer;
  readonly readLinks: LinksAnswer;
  readonly readReport: ReportAnswer;
  readonly readResources: ResourcesAnswer;
  readonly pressResource: PressAnswer;
  readonly giveUpWorktree: ArchivedAnswer;
  readonly readArchive: ArchiveAnswer;
  readonly restoreTendy: ArchivedAnswer;
  readonly forgetTendy: ArchivedAnswer;
  readonly readAgain: AgainAnswer;
  readonly boardLayout: BoardLayout;
  readonly viewBoard: CommentAnswer;
  readonly readSettings: SettingsAnswer;
  readonly changeSettings: ChangeAnswer;
  readonly openWord: WordOpened;
  readonly pressWord: PressAnswer;
  readonly findWords: WordsFound | null;
};

type Asks = {
  readonly pressBoard: {
    readonly on: PressedOn;
    readonly press: PressShown;
    readonly input: Json;
  };
  readonly readFields: { readonly on: PressedOn; readonly press: PressShown };
  readonly tellBoard: { readonly on: PressedOn; readonly words: string };
  readonly setRepository: {
    readonly garden: TendyId;
    readonly value: string | null;
  };
  readonly browseFolders: {
    readonly garden: TendyId;
    readonly at: string | null;
  };
  readonly replyComment: { readonly thread: ThreadId; readonly body: string };
  readonly resolveComment: {
    readonly thread: ThreadId;
    readonly resolved: boolean;
  };
  readonly deleteComment: { readonly thread: ThreadId };
  readonly clearComments: { readonly tendy: TendyId };
  readonly sayTo: {
    readonly tendy: TendyId;
    readonly words: string;
    readonly id: SayId;
    readonly goes: Goes;
  };
  readonly beginTendy: { readonly tendy: TendyId };
  readonly writeCard: DraftCard;
  readonly readLinks: Record<never, never>;
  readonly readReport: { readonly machine: string };
  readonly readResources: ResourcesAsked;
  readonly pressResource: ResourcePress;
  readonly giveUpWorktree: {
    readonly machine: string;
    readonly owner: TendyId;
    readonly shown: ShownHolds;
  };
  readonly readArchive: Record<never, never>;
  readonly restoreTendy: { readonly tendy: TendyId };
  readonly forgetTendy: { readonly tendy: TendyId };
  readonly readAgain: {
    readonly on: PressedOn;
    readonly source: SourceBinding;
  };
  readonly boardLayout: LayoutRequest;
  readonly viewBoard: { readonly garden: TendyId; readonly view: BoardView };
  readonly readSettings: { readonly garden: SettingsOf };
  readonly changeSettings: {
    readonly garden: TendyId;
    readonly changes: readonly (SettingChange | TypedChange)[];
  };
  readonly openWord: WordAsked;
  readonly pressWord: WordPressed;
  readonly findWords: {
    readonly garden: TendyId;
    readonly texts: readonly string[];
  };
};

export type Question<K extends keyof Answers> = { readonly kind: K } & Asks[K];

export type AnyQuestion = {
  readonly [K in keyof Answers]: Question<K>;
}[keyof Answers];

export type Send = (act: Act) => Promise<void> | void;

export type Ask = <K extends keyof Answers>(
  question: Question<K>,
) => Promise<Answers[K]>;

export type Presses = {
  readonly send: Send;
  readonly ask: Ask;
  readonly ids: Ids;
};

export type Answering = {
  readonly [K in keyof Answers]: (question: Question<K>) => Promise<Answers[K]>;
};

export const askOf =
  (answering: Answering): Ask =>
  <K extends keyof Answers>(question: Question<K>) =>
    answering[question.kind](question);

export const pressesOf = (
  send: Send,
  answering: Answering,
  ids: Ids,
): Presses => ({ send, ids, ask: askOf(answering) });

export type { Act } from "../../../../packages/view/src/index";
