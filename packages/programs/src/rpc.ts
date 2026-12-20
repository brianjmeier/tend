import type { Input } from "../../world/src/index";
import { lineWriter } from "./lines";
import { fieldsOf, type Fields } from "./fields";

export type Answered =
  | { readonly kind: "result"; readonly result: Fields }
  | { readonly kind: "error"; readonly why: string }
  | { readonly kind: "gone" };

export type Asked = {
  readonly id: number;
  readonly sent: Promise<boolean>;
  readonly answered: Promise<Answered>;
};

const NOT_SERVED = -32601;

export type Rpc = {
  request(method: string, params: Fields): Asked;
  notify(method: string, params: Fields | null): Promise<boolean>;
  reply(id: unknown, result: Fields): Promise<boolean>;
  refuse(id: unknown, why: string): Promise<boolean>;
  heard(frame: Fields): void;
  end(): void;
};

export const rpcOver = (input: Input, header: Fields): Rpc => {
  const waiting = new Map<number, (answered: Answered) => void>();
  const writeLine = lineWriter(input);
  let count = 0;

  const write = (frame: Fields): Promise<boolean> =>
    writeLine(JSON.stringify({ ...header, ...frame }));

  const settle = (id: number, answered: Answered): void => {
    waiting.get(id)?.(answered);
    waiting.delete(id);
  };

  return {
    request: (method, params) => {
      count += 1;
      const id = count;
      const answered = new Promise<Answered>((resolve) => {
        waiting.set(id, resolve);
      });
      const sent = write({ id, method, params }).then((ok) => {
        if (!ok) settle(id, { kind: "gone" });
        return ok;
      });
      return { id, sent, answered };
    },
    notify: (method, params) =>
      write(params === null ? { method } : { method, params }),
    reply: (id, result) => write({ id, result }),
    refuse: (id, why) =>
      write({ id, error: { code: NOT_SERVED, message: why } }),
    heard: (frame) => {
      if (typeof frame.id !== "number" || Object.hasOwn(frame, "method"))
        return;
      if (frame.error === undefined) {
        settle(frame.id, { kind: "result", result: fieldsOf(frame.result) });
        return;
      }
      const message = fieldsOf(frame.error).message;
      settle(frame.id, {
        kind: "error",
        why: typeof message === "string" ? message : "no reason given",
      });
    },
    end: () => {
      for (const id of [...waiting.keys()]) settle(id, { kind: "gone" });
    },
  };
};
