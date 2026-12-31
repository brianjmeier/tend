import {
  SETTINGS_TOPICS,
  type TendJob,
} from "../../../../packages/protocol/src/index";
import type { SkillDeclaration } from "../../../../packages/tend/src/role";

export const JOB_SKILLS: { readonly [Job in TendJob]: SkillDeclaration } = {
  models: {
    name: "models-and-providers",
    description: `${SETTINGS_TOPICS.models}: providers, model presets, model matches and banned models.`,
    body: `Use settings.read to see available providers and model IDs. Define named families at Home with models.families: each has an id, name and ordered members (exact model IDs or a pattern with one * for the newest matching release). Give each preset an ordered routes list. Each route has provider (the ID from providers.catalog in tendy.options or from settings.read), model, family (true for a family ID), effort and nearest (whether to accept the closest effort). When defaultAllowed is true, model and effort null with family and nearest false use that provider’s program default. Use tendy.pick to replace or clear the whole list for a Tendy below you. Use models.defaults for garden and role presets. In models.banned, use {model, on: {kind: "provider", provider}} for one provider ID. A personal choice wins over the role, then the nearest garden. Safety keeps its own reviewer in gate.reviewer.

Draw this job's section on a board with JobSection("models").`,
  },
  safety: {
    name: "safety",
    description: `${SETTINGS_TOPICS.safety}: the gate, the rules Safety judges calls by, and what Safety's reviewer runs on.`,
    body: `Safety judges each call a Tendy makes before it runs.

Settings › ${SETTINGS_TOPICS.safety} lists each machine’s default. Home uses the default on the machine where it runs. Moving Home does not move that choice. Gardens can override their machine’s default. Adding a reviewer provider does not turn off Safety or guarantee approval.

Where review is chosen but no reviewer is configured, calls run unchecked unless a garden above runs on a linked machine. In that case a call needing review is refused until a reviewer can start. While reviewing, Home's rules and decisions on another machine count here only where they refuse or ask the reviewer. Propose what should be allowed here in a local garden. What Home refuses stays refused here.

Draw this job's section on a board with JobSection("safety").`,
  },
  pullRequests: {
    name: "pull-requests-and-review",
    description: `${SETTINGS_TOPICS.pullRequests}: how Tend lands pull requests and treats what reviewers leave on them.`,
    body: `This job keeps how Tend lands pull requests and what it does with what reviewers leave on them.

You keep Home's value. A garden follows it unless that garden sets its own, and a garden's own value is changed by the Tendy heading it, not by you.

Draw this job's section on a board with JobSection("pullRequests").`,
  },
  gardens: {
    name: "gardens-and-roles",
    description: `How gardens and roles behave at Home: what each role carries and starts from, listeners, the Backyard, repositories, and settings whose job nobody declares.`,
    body: `This job keeps how gardens and roles behave at Home. On the Settings page the toolkits each role carries and the board it starts from are under ${SETTINGS_TOPICS.roles}, the listener switch and snooze settings under ${SETTINGS_TOPICS.listeners}, and a garden's repository under ${SETTINGS_TOPICS.repositories}.

What a role carries changes every Tendy wearing that role, so name the role in what you propose.

A toolkit's setting whose job no loaded toolkit declares is listed under ${SETTINGS_TOPICS.gardens} until a toolkit declaring that job loads: say so when you show one.

Draw this job's section on a board with JobSection("gardens").`,
  },
  machines: {
    name: "machines-and-phone",
    description: `What each machine runs for its Tendies, under ${SETTINGS_TOPICS.resources} in Settings: how many browsers, servers, databases and heavy commands run at once, and how long an idle browser, server or database is kept.`,
    body: `This job keeps what each machine runs for its Tendies: browsers, servers and databases, and when it takes them back, and whether heavy commands, such as builds and test runs, wait in line and how many run at once. On the Settings page all of these are under ${SETTINGS_TOPICS.resources}.

Linking another machine, moving Home and pairing a phone are not settings: the person does them on the Settings page, so send them there: to ${SETTINGS_TOPICS.machines} for the first two, to ${SETTINGS_TOPICS.phone} for a phone.

Draw this job's section on a board with JobSection("machines").`,
  },
  look: {
    name: "look-and-keys",
    description: `${SETTINGS_TOPICS.look}: how Tend looks and the keys that open it, kept by each machine.`,
    body: `This job keeps how Tend looks and the keys that bring it up, and whether Home's Tendy listens and watches.

Each machine keeps these for itself, not Home, so \`settings.read\` may list none of them for you: tell the person they change them on the Settings page of the machine they use, under ${SETTINGS_TOPICS.look}, or under ${SETTINGS_TOPICS.voice} for listening and watching.

In Tend's own window on macOS, the Notifications row says whether the system allows Tend's notifications. Only the person can change that, in System Settings, which the row opens.

Draw this job's section on a board with JobSection("look").`,
  },
};
