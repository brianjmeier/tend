import { fieldsOf, type Fields } from "../fields";
import { LINGER_MS, mcpServer, paused, type Server } from "../stand-in-kit";

export const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
};

export const answer = (id: unknown, result: Fields): void =>
  say({ id, result });

export const fault = (id: unknown, message: string): void =>
  say({ id, error: { code: -32603, message } });

export const promptWords = (params: Fields): string =>
  Array.isArray(params.prompt)
    ? params.prompt.map((part) => String(fieldsOf(part).text ?? "")).join("\n")
    : "";

export const connect = (
  reach: Fields,
  client: string,
): Promise<Server | null> =>
  mcpServer(
    String(reach.name),
    String(reach.command),
    Array.isArray(reach.args) ? reach.args.map(String) : [],
    (Array.isArray(reach.env) ? reach.env : []).map((one): [string, string] => [
      String(fieldsOf(one).name),
      String(fieldsOf(one).value),
    ]),
    client,
  );

export type Turn = {
  readonly id: unknown;
  cancelled: boolean;
  wake: () => void;
};

export const lingered = (now: Turn): Promise<void> =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, LINGER_MS);
    now.wake = () => {
      clearTimeout(timer);
      resolve();
    };
  });

export type WireSpelling = {
  readonly askId: (count: number) => string | number;
  readonly messagePrefix: string;
};

export type Wire = {
  mint(prefix: string): string;
  ask(method: string, params: Fields): Promise<Fields>;
  settle(id: unknown, frame: Fields): void;
  update(change: Fields): void;
  spoken(
    sessionUpdate: "agent_message_chunk" | "agent_thought_chunk",
    words: string,
  ): Promise<void>;
};

export const wire = (
  spelling: WireSpelling,
  conversation: () => string | null,
): Wire => {
  const asked = new Map<string, (answer: Fields) => void>();
  let asks = 0;
  let items = 0;

  const mint = (prefix: string): string => {
    items += 1;
    return `${prefix}${items}`;
  };

  const update = (change: Fields): void =>
    say({
      method: "session/update",
      params: { sessionId: conversation(), update: change },
    });

  return {
    mint,
    ask: (method, params) => {
      const id = spelling.askId(asks);
      asks += 1;
      const answered = new Promise<Fields>((resolve) => {
        asked.set(String(id), resolve);
      });
      say({ id, method, params });
      return answered;
    },
    settle: (id, frame) => asked.get(String(id))?.(frame),
    update,
    spoken: async (sessionUpdate, words) => {
      const messageId = mint(spelling.messagePrefix);
      for (const word of words.split(/(?<= )/)) {
        update({
          sessionUpdate,
          messageId,
          content: { type: "text", text: word },
        });
        await paused();
      }
    },
  };
};
