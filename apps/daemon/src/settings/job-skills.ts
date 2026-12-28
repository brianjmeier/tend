import type { TendJob } from "../../../../packages/protocol/src/index";
import type { SkillDeclaration } from "../../../../packages/tend/src/role";

export const JOB_SKILLS: { readonly [Job in TendJob]: SkillDeclaration } = {
  models: {
    name: "models-and-accounts",
    description:
      "Models and accounts: the programs, fallbacks and banned models at Home, and what each role runs on.",
    body: `Models and accounts keeps how Home's Tendies reach their models: the programs, the fallbacks and the models nobody may use.

It also keeps which program, model and account each role runs on: \`settings.read\` lists them as each role's models and accounts. The one exception is Safety's reviewer, whose picks Safety keeps.

Draw this job's section on a board with JobSection("models").`,
  },
  safety: {
    name: "safety",
    description:
      "Safety: the gate, the rules Safety judges calls by, and what Safety's reviewer runs on.",
    body: `Safety judges each call a Tendy makes before it runs.

With no reviewer chosen, Safety is off however the gate is set, and every call runs unchecked: choosing what Safety's reviewer runs on is what turns it on, so say so before proposing the gate alone. A garden that stands under one on a linked machine is reviewed all the same: a call there that needs a review is refused until a reviewer can start.

With Home on another machine, Home's rules and decisions count on the computer the person sits at only where they refuse or ask the reviewer. Propose what should be allowed there in a garden on that computer. What Home refuses stays refused there.

Draw this job's section on a board with JobSection("safety").`,
  },
  pullRequests: {
    name: "pull-requests-and-review",
    description:
      "Pull requests and review: how Tend lands pull requests and treats what reviewers leave on them.",
    body: `Pull requests and review keeps how Tend lands pull requests and what it does with what reviewers leave on them.

You keep Home's value. A garden follows it unless that garden sets its own, and a garden's own value is changed by the Tendy heading it, not by you.

Draw this job's section on a board with JobSection("pullRequests").`,
  },
  gardens: {
    name: "gardens-and-roles",
    description:
      "Gardens and roles: what each role carries and starts from, Automations, the Backyard, and settings whose job nobody declares.",
    body: `Gardens and roles keeps how gardens and roles behave at Home: the toolkits each role carries, the board it starts from, Automations and the Backyard.

What a role carries changes every Tendy wearing that role, so name the role in what you propose.

A toolkit's setting whose job no loaded toolkit declares is listed here until a toolkit declaring that job loads: say so when you show one.

Draw this job's section on a board with JobSection("gardens").`,
  },
  machines: {
    name: "machines-and-phone",
    description:
      "Machines and phone: how many browsers and servers each machine runs for its Tendies, and how long it keeps them.",
    body: `Machines and phone keeps what each machine runs for its Tendies, such as browsers and servers, and when it takes them back.

Linking another machine, moving Home and pairing a phone are not settings: the person does them on the Settings page, so send them there.

Draw this job's section on a board with JobSection("machines").`,
  },
  look: {
    name: "look-and-keys",
    description:
      "Look and keys: how Tend looks and the keys that open it, kept by each machine.",
    body: `Look and keys keeps how Tend looks and the keys that bring it up.

Each machine keeps these for itself, not Home, so \`settings.read\` may list none of them for you: tell the person they change them on the Settings page of the machine they use.

In Tend's own window on macOS, the Notifications row says whether the system allows Tend's notifications. Only the person can change that, in System Settings, which the row opens.

Draw this job's section on a board with JobSection("look").`,
  },
};
