import type { Json } from "../../../protocol/src/index";
import type { Piped } from "../../../world/src/index";
import { onlyUnshown, type Unshown } from "../acp/asks";
import {
  conversation as acpConversation,
  type Asking,
  type Conversation,
  type Speaker,
} from "../acp/conversation";
import { isFields, filledTextOf, textOf } from "../fields";
import type { Launched } from "../index";
import { hookCall } from "./hook";
import { WHO } from "./models";
import { following } from "./translate";

export { ASK_PATIENCE_MS, type Asking } from "../acp/conversation";

const speaker = (): Speaker<Unshown> => ({
  who: WHO,
  follow: following(),
  spellings: onlyUnshown(WHO),
  questionOf: (call, cwd) => {
    const kind = textOf(call.kind) ?? "other";
    return {
      tool: filledTextOf(call.title) ?? kind,
      kind,
      input: isFields(call.rawInput) ? (call.rawInput as Json) : {},
      cwd,
    };
  },
  refusals: ["reject_once", "reject_always"],
  hookCall,
  passes: () => false,
  compactPrompt: () => "/compact",
});

export const conversation = (
  piped: Piped,
  launched: Launched,
  asking: Asking,
  signal: AbortSignal,
): Conversation => acpConversation(piped, launched, asking, speaker(), signal);
