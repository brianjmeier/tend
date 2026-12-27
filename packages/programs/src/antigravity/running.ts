import type { Json } from "../../../protocol/src/index";
import type { Piped } from "../../../world/src/index";
import {
  conversation as acpConversation,
  type Asking as AcpAsking,
  type Conversation,
  type Speaker,
} from "../acp/conversation";
import { textOf } from "../fields";
import type { Launched } from "../index";
import { spellings, type Spelling } from "./asks";
import { callInput, hookCall, isOwnTendTool } from "./hook";
import { WHO } from "./models";
import { following } from "./translate";

export { ASK_PATIENCE_MS } from "../acp/conversation";

export type Asking = AcpAsking & { readonly server: string };

const speaker = (server: string): Speaker<Spelling> => ({
  who: WHO,
  follow: following(server),
  spellings,
  questionOf: (call, cwd) => {
    const kind = textOf(call.kind) ?? "other";
    return {
      tool: textOf(call.name) ?? textOf(call.title) ?? kind,
      kind,
      input: callInput(call) as Json,
      cwd,
    };
  },
  refusals: ["reject_once"],
  hookCall,
  passes: (call) =>
    isOwnTendTool(
      server,
      textOf(call.name),
      textOf(call.kind),
      callInput(call),
    ),
  compactPrompt: (keep) =>
    keep === null || keep.trim() === ""
      ? "/compact"
      : `/compact ${keep.trim()}`,
});

export const conversation = (
  piped: Piped,
  launched: Launched,
  asking: Asking,
  signal: AbortSignal,
): Conversation =>
  acpConversation(piped, launched, asking, speaker(asking.server), signal);
