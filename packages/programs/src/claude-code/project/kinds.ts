import { agents } from "./agents";
import { notUsed, orNotUsed, type Kind } from "./part";
import { under } from "./reading";
import { servers } from "./servers";
import { settings, settingsHooks } from "./settings";
import { commands, skills } from "./skills";
import { above, below, localWords, rules } from "./words";

const KNOWN =
  /^(?:settings(?:\.local)?\.json|skills|commands|agents|rules|output-styles|hooks|worktrees|agent-memory|agent-memory-local|claude(?:\.local)?\.md|launch\.json|scheduled_tasks\.\w+|plans|todos|licen[cs]e|notice|\..*|.*\.(?:gif|ico|jpe?g|lock|log|md|pdf|png|svg|txt|webp))$/i;

const others: Kind = async ({ isPersons, place: { cwd }, reading }) =>
  isPersons(cwd)
    ? []
    : orNotUsed(".claude", async () => {
        const unknown = (await reading.names(under(cwd, ".claude"))).filter(
          (name) => !KNOWN.test(name),
        );
        return unknown.length === 0
          ? []
          : [notUsed("In .claude", unknown.join(", "))];
      });

export const KINDS: readonly Kind[] = [
  settings,
  settingsHooks,
  servers,
  skills,
  commands,
  agents,
  localWords,
  rules,
  above,
  below,
  others,
];
