import type { Piped } from "../../../world/src/index";
import { answerRefusal, book, notWaiting } from "../asking";
import type {
  AskedId,
  AskTaken,
  TakenBack,
  Delivered,
  Delivery,
  Interrupt,
  ProgramEvent,
  Running,
} from "../index";
import {
  attachedFileLine,
  FOUR_IMAGES,
  splitInline,
  withAttachmentManifest,
  withSelection,
  wordsWithImages,
} from "../attachments";
import { lines, lineWriter } from "../lines";
import { eventQueue } from "../queue";
import {
  askerOf,
  dialogOf,
  spelled,
  toolMark,
  wordsFrame,
  type Spelling,
} from "./asks";
import { commandsOf } from "../commands";
import { fieldsOf } from "../fields";
import { skillKind } from "./skills";
import type { SpentSigns } from "../spent";
import {
  answerOf,
  following,
  STATS_COMMAND,
  userStarted,
  type Answer,
} from "./translate";

const PROCESSING = "Agent is already processing";

const STEERED_IN: ProgramEvent = { kind: "steered-in" };

const BUSY = [
  PROCESSING,
  "Cannot submit a prompt while compaction is in progress",
];

const COMMAND_PREFIX = "tend-";

const STATS_PREFIX = "tend-stats-";

type Command = { readonly type: string; readonly [field: string]: unknown };

type Sent = {
  readonly written: Promise<boolean>;
  readonly answered: Promise<Answer | null>;
};

const COMMANDS_PREFIX = "tend-commands-";

const summaryOf = (data: unknown): string | null => {
  const said = fieldsOf(data).summary;
  return typeof said === "string" && said !== "" ? said : null;
};

type Worded =
  | { readonly kind: "command"; readonly command: Command }
  | { readonly kind: "refused"; readonly why: string };

const wordsOf = (delivery: Delivery, type: string): Worded => {
  const split = splitInline(delivery.attachments, FOUR_IMAGES);
  if (split.kind === "refused") return split;
  const images = split.images.map((image) => ({
    type: "image",
    data: image.base64,
    mimeType: image.mimeType,
  }));
  const message = withSelection(
    withAttachmentManifest(
      wordsWithImages(delivery.text, images.length),
      split.others.map(attachedFileLine),
    ),
    delivery.pointed,
  );
  return {
    kind: "command",
    command:
      images.length === 0 ? { type, message } : { type, message, images },
  };
};

const STREAMING: Readonly<Record<Delivery["mode"], string | null>> = {
  prompt: null,
  steer: "steer",
  followUp: "followUp",
  queue: null,
};

const promptOf = (command: Command, delivery: Delivery): Command => {
  const streaming = STREAMING[delivery.mode];
  return streaming === null
    ? command
    : { ...command, streamingBehavior: streaming };
};

const runs = (answer: Answer): boolean => {
  if (!answer.success) return answer.error.startsWith(PROCESSING);
  return fieldsOf(answer.data).disposition !== "handled";
};

export const runningOver = (
  piped: Piped,
  opening: readonly ProgramEvent[],
  handed: readonly string[],
  spent: SpentSigns,
  signal: AbortSignal,
): Running => {
  const queue = eventQueue(opening);
  const waiting = new Map<string, (answer: Answer | null) => void>();
  const prompts = new Set<string>();
  const asks = book<Spelling>();
  let tools: { readonly call: string; readonly name: string }[] = [];
  let followUp: {
    readonly id: AskedId;
    readonly words: string;
    readonly done: (taken: AskTaken) => void;
  } | null = null;
  const writeLine = lineWriter(piped.input);
  let gone = false;
  let busy = false;
  let unread = 0;
  let stopping = false;
  let usersSeen = 0;
  let compacting = false;
  let toldByAnswer = false;
  let sent = 0;
  let statsAsked = 0;
  let listings = 0;

  const push = (event: ProgramEvent): void => queue.push(event);

  const settle = (id: string, answer: Answer | null): void => {
    waiting.get(id)?.(answer);
    waiting.delete(id);
  };

  const send = (command: Command): Sent => {
    sent += 1;
    return sendAs(`${COMMAND_PREFIX}${sent}`, command);
  };

  const sendPrompt = (command: Command): Sent => {
    sent += 1;
    const id = `${COMMAND_PREFIX}${sent}`;
    prompts.add(id);
    return sendAs(id, command);
  };

  const sendAs = (id: string, command: Command): Sent => {
    const answered = new Promise<Answer | null>((resolve) => {
      waiting.set(id, resolve);
    });
    const wrote = writeLine(JSON.stringify({ ...command, id })).then((ok) => {
      if (!ok) settle(id, null);
      return ok;
    });
    return { written: wrote, answered };
  };

  const askStats = (): void => {
    statsAsked += 1;
    void sendAs(`${STATS_PREFIX}${statsAsked}`, { type: STATS_COMMAND });
  };

  const endFollowUp = (): void => {
    const open = followUp;
    followUp = null;
    open?.done(notWaiting("Pi", open.id));
  };

  const takenBack = (because: TakenBack): void => {
    endFollowUp();
    for (const event of asks.backAll(because)) push(event);
  };

  const asked = (line: string): void => {
    const dialog = dialogOf(line);
    if (dialog === null) return;
    const words = followUp;
    if (
      words !== null &&
      (dialog.method === "input" || dialog.method === "editor")
    ) {
      followUp = null;
      void writeLine(wordsFrame(dialog.asked.id, words.words)).then((ok) =>
        words.done(ok ? { kind: "taken" } : notWaiting("Pi", words.id)),
      );
      return;
    }
    takenBack("program");
    push(
      asks.raise(dialog.asked, {
        method: dialog.method,
        freeform: dialog.freeform,
        asker: askerOf(tools),
      }),
    );
  };

  const toolEnded = (line: string): void => {
    const mark = toolMark(line);
    if (mark?.kind === "started")
      tools = [...tools, { call: mark.call, name: mark.name }];
    if (mark?.kind !== "ended") return;
    tools = tools.filter((tool) => tool.call !== mark.call);
    const closing = asks
      .open()
      .filter((held) =>
        held.spelling.asker === null
          ? tools.length === 0
          : held.spelling.asker === mark.call,
      );
    for (const held of closing)
      for (const event of asks.back(held.asked.id, "program")) push(event);
  };

  const follow = following(spent);

  const commandKind = skillKind(handed);

  const askCommands = (): void => {
    listings += 1;
    void sendAs(`${COMMANDS_PREFIX}${listings}`, {
      type: "get_commands",
    }).answered.then((answer) => {
      const commands =
        answer === null || !answer.success
          ? null
          : commandsOf(fieldsOf(answer.data).commands, commandKind);
      if (commands !== null) push({ kind: "commands", commands });
    });
  };

  const readIn = (line: string): void => {
    if (!userStarted(line)) return;
    usersSeen += 1;
    if (usersSeen === 1 || unread === 0) return;
    unread -= 1;
    push(STEERED_IN);
  };

  const readNow = (): void => {
    unread = Math.max(0, unread - 1);
    push(STEERED_IN);
  };

  const heard = (line: string): void => {
    const answer = answerOf(line);
    if (answer !== null && prompts.delete(answer.id) && runs(answer))
      busy = true;
    if (answer !== null) settle(answer.id, answer);
    asked(line);
    toolEnded(line);
    readIn(line);
    for (const event of follow(line)) {
      if (event.kind === "turn-started") busy = true;
      if (event.kind === "turn-ended") {
        busy = false;
        stopping = false;
        unread = 0;
        usersSeen = 0;
        takenBack("turn-ended");
        tools = [];
        askStats();
      }
      const over =
        event.kind === "context-reset" || event.kind === "compaction-failed";
      const toldAlready = over && toldByAnswer;
      if (over) compacting = false;
      if (over || event.kind === "compacting") toldByAnswer = false;
      if (!toldAlready) push(event);
      if (event.kind === "turn-ended") askCommands();
    }
  };

  const finish = async (): Promise<void> => {
    await (async () => {
      for await (const line of lines(piped.output)) heard(line);
    })().catch(() => null);
    gone = true;
    busy = false;
    for (const id of [...waiting.keys()]) settle(id, null);
    takenBack("exited");
    const exit = await piped.group.wait();
    push({ kind: "exited", code: exit.kind === "code" ? exit.code : null });
    queue.end();
  };

  const end = (): void => {
    void piped.input.close().catch(() => null);
    void piped.group.kill();
  };

  if (signal.aborted) end();
  signal.addEventListener("abort", end, { once: true });
  void finish();
  askStats();
  askCommands();

  return {
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone", beforeSend: true };
      if (delivery.mode === "queue")
        return { kind: "unsupported", mode: delivery.mode };
      const worded = wordsOf(delivery, "prompt");
      if (worded.kind === "refused") return worded;
      if (delivery.mode === "steer" && stopping) return { kind: "busy" };
      const steering = delivery.mode === "steer";
      if (steering) unread += 1;
      const command = sendPrompt(promptOf(worded.command, delivery));
      const answer = (await command.written) ? await command.answered : null;
      if (
        answer?.success === true &&
        steering &&
        fieldsOf(answer.data).disposition === "started"
      )
        readNow();
      if (answer?.success === true) return { kind: "taken" };
      if (steering) unread -= 1;
      if (answer === null) return { kind: "gone" };
      if (BUSY.some((said) => answer.error.startsWith(said)))
        return { kind: "busy" };
      return { kind: "refused", why: answer.error };
    },
    events: () => queue.events(),
    stop: async (): Promise<Interrupt> => {
      if (gone || !busy) return { kind: "nothing-running" };
      takenBack("stopped");
      stopping = true;
      const command = send({ type: "abort" });
      if (!(await command.written))
        return { kind: "refused", why: "Pi's input is closed" };
      const answer = await command.answered;
      if (answer === null) return { kind: "nothing-running" };
      if (answer.success) return { kind: "accepted" };
      return {
        kind: "refused",
        why: `Pi would not abort its turn: ${answer.error}`,
      };
    },
    recheckBackground: async () => {},
    compact: async (keep): Promise<Delivered> => {
      if (gone) return { kind: "gone" };
      if (busy) return { kind: "busy" };
      compacting = true;
      toldByAnswer = false;
      const command = send(
        keep === null
          ? { type: "compact" }
          : { type: "compact", customInstructions: keep },
      );
      if (!(await command.written)) return { kind: "gone" };
      void command.answered.then((answer) => {
        if (!compacting) return;
        compacting = false;
        toldByAnswer = true;
        push(
          answer !== null && answer.success
            ? { kind: "context-reset", summary: summaryOf(answer.data) }
            : { kind: "compaction-failed" },
        );
      });
      return { kind: "taken" };
    },
    answer: async (id, answer): Promise<AskTaken> => {
      const held = asks.held(id);
      if (held === null || gone) return notWaiting("Pi", id);
      const wrong = answerRefusal(held.asked, answer);
      if (wrong !== null) return { kind: "refused", why: wrong };
      const spoken = spelled(id, held.spelling, answer);
      if (spoken.kind === "refused")
        return { kind: "refused", why: spoken.why };
      asks.answered(id);
      if (spoken.kind === "spoken")
        return (await Promise.all(spoken.frames.map(writeLine))).every(
          (ok) => ok,
        )
          ? { kind: "taken" }
          : notWaiting("Pi", id);
      const second = new Promise<AskTaken>((resolve) => {
        followUp = { id, words: spoken.words, done: resolve };
      });
      if (!(await writeLine(spoken.frame))) endFollowUp();
      return second;
    },
  };
};
