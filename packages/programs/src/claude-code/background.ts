import { fieldsOf, listOf, textOf, type Fields } from "../fields";
import type { ProgramEvent } from "../index";

const RUNNING: ProgramEvent = { kind: "background", work: "running" };

const NONE_LEFT: ProgramEvent = { kind: "background", work: "none" };

export type BackgroundWatch = {
  read(frame: Fields, events: readonly ProgramEvent[]): readonly ProgramEvent[];
  starts(): number;
  heardSinceAsked(): boolean;
  unconfirmed(): readonly ProgramEvent[];
};

const READ_IN_A_TURN: readonly unknown[] = ["completed", "failed"];

const endsATaskToRead = (frame: Fields): boolean =>
  READ_IN_A_TURN.includes(
    frame.subtype === "task_updated"
      ? fieldsOf(frame.patch).status
      : frame.status,
  );

const isFromAnAgent = (frame: Fields): boolean =>
  typeof frame.parent_tool_use_id === "string" ||
  (frame.type === "system" && frame.subtype === "task_progress");

// Claude Code reads a background task's end in a turn it starts itself, so the work is over only once its session is idle. A version that says no session state is taken at its task events.
export const watchBackground = (): BackgroundWatch => {
  const active = new Set<string>();
  let starts = 0;
  let heard = false;
  let session: "unsaid" | "running" | "idle" = "unsaid";
  let unread = false;
  let ended: readonly ProgramEvent[] = [];

  const started = (id: string | null): readonly ProgramEvent[] => {
    if (!id) return [];
    const running = active.size > 0;
    if (!running) heard = false;
    if (!active.has(id)) starts += 1;
    active.add(id);
    return running ? [] : [RUNNING];
  };

  const tasks = (frame: Fields): readonly ProgramEvent[] => {
    if (frame.isReplay === true) return [];
    if (frame.type === "user") {
      const result = fieldsOf(frame.tool_use_result);
      return started(
        textOf(result.backgroundTaskId) ??
          (result.status === "async_launched" ? textOf(result.agentId) : null),
      );
    }
    if (frame.type !== "system") return [];
    if (frame.subtype === "background_tasks_changed") {
      active.clear();
      for (const task of listOf(frame.tasks)) {
        const fields = fieldsOf(task);
        started(textOf(fields.id) ?? textOf(fields.task_id));
      }
      return [];
    }
    const id = textOf(frame.task_id);
    if (id === null) return [];
    if (frame.subtype === "task_started") return started(id);
    const finished =
      frame.subtype === "task_updated" &&
      ["completed", "failed", "stopped"].includes(
        textOf(fieldsOf(frame.patch).status) ?? "",
      );
    if (frame.subtype !== "task_notification" && !finished) return [];
    return active.delete(id) && active.size === 0 ? [NONE_LEFT] : [];
  };

  const release = (): readonly ProgramEvent[] => {
    const held = ended;
    ended = [];
    return held;
  };

  const over = (): readonly ProgramEvent[] => {
    unread = false;
    return [NONE_LEFT, ...release()];
  };

  const passes = (frame: Fields, event: ProgramEvent): boolean => {
    if (event.kind === "background") {
      unread =
        event.work === "none" &&
        (unread || session === "running" || endsATaskToRead(frame));
      return !unread;
    }
    if (event.kind !== "turn-ended" || !unread) return true;
    ended = [event];
    return false;
  };

  return {
    read: (frame, events) => {
      if (isFromAnAgent(frame)) heard = true;
      const read = [...tasks(frame), ...events];
      if (
        frame.type === "system" &&
        frame.subtype === "session_state_changed"
      ) {
        session = frame.state === "idle" ? "idle" : "running";
        return session === "idle" && unread ? over() : read;
      }
      if (session === "unsaid") return read;
      const goesOn = frame.type === "system" && frame.subtype === "init";
      return [
        ...(goesOn ? release() : []),
        ...read.filter((event) => passes(frame, event)),
      ];
    },
    starts: () => starts,
    heardSinceAsked: () => {
      const was = heard;
      heard = false;
      return was;
    },
    unconfirmed: () => {
      active.clear();
      return over();
    },
  };
};
