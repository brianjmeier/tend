import type { Scenario } from "../scenario";
import { admitGateCall } from "./admit-gate-call";
import { boardChangedByProposal } from "./board-changed-by-proposal";
import { builderBecomesFixer } from "./builder-becomes-fixer";
import { builderInAGarden } from "./builder-in-a-garden";
import { gardenDescribed } from "./garden-described";
import { homeToolkitOnASchedule } from "./home-toolkit-on-a-schedule";
import { onASecondMachine } from "./on-a-second-machine";
import { reviewerBesideIt } from "./reviewer-beside-it";
import { reviewersGardenByAskingHome } from "./reviewers-garden-by-asking-home";
import { roleCodeReloads } from "./role-code-reloads";

export const SCENARIOS: readonly Scenario[] = [
  builderInAGarden,
  reviewerBesideIt,
  onASecondMachine,
  admitGateCall,
  roleCodeReloads,
  builderBecomesFixer,
  homeToolkitOnASchedule,
  boardChangedByProposal,
  gardenDescribed,
  reviewersGardenByAskingHome,
];
