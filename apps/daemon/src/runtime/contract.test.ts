import { KIT_VERSION } from "../../../../packages/kit/src/index";
import { contract } from "../../../../packages/tend/src/testing/index";
import boardToolkit from "../../../../toolkits/board/index";
import gardenToolkit from "../../../../toolkits/garden/index";
import valuesToolkit from "../../../../toolkits/values/index";
import branchToolkit from "../../../../toolkits/branch/index";
import { HOLDING } from "../../../../toolkits/pr/fixtures";
import {
  actingDaemon,
  branchingDaemon,
  pinningDaemon,
  commentingDaemon,
  daemonBench,
  describingDaemon,
  erasingDaemon,
  fetchingDaemon,
  holdingDaemon,
  listingDaemon,
  machinesDaemon,
  makersDaemon,
  namingDaemon,
  owningDaemon,
  pressingDaemon,
  proposingDaemon,
  safetyDaemon,
  troublesDaemon,
  valuesDaemon,
} from "./test-support/bench";

contract.calls(daemonBench);
contract.nestedCalls(daemonBench);
contract.stores(daemonBench);
contract.listeners(daemonBench);
contract.taughtListeners(daemonBench);
contract.published(daemonBench);
contract.supervisors(daemonBench);
contract.briefs(daemonBench);
contract.tendies(daemonBench);
contract.places(daemonBench);
contract.roles(daemonBench);
contract.results(daemonBench);
contract.asks(daemonBench);
contract.gardens(daemonBench);
contract.handing(daemonBench);
contract.programTools(owningDaemon);
contract.fetching(fetchingDaemon);
contract.ownActs(actingDaemon);
contract.keptCommands(safetyDaemon);
contract.refusedCalls(owningDaemon);
contract.recentCalls(daemonBench);
contract.troubles(troublesDaemon);
contract.naming(namingDaemon);
contract.proposals(proposingDaemon);
contract.boardStarts(proposingDaemon);
contract.boardReads(proposingDaemon);
contract.comments(commentingDaemon);
contract.pressing(pressingDaemon);
contract.makers(makersDaemon, boardToolkit);
contract.describing(describingDaemon, boardToolkit, KIT_VERSION);
contract.erasing(erasingDaemon, boardToolkit);
contract.paging(erasingDaemon, boardToolkit);
contract.placing(erasingDaemon, boardToolkit);
contract.listedPresses(listingDaemon);
contract.values(valuesDaemon, valuesToolkit);
contract.baseReads(daemonBench, gardenToolkit);
contract.holders(holdingDaemon, HOLDING);
contract.machinesRead(machinesDaemon);
contract.branches(branchingDaemon, branchToolkit);
contract.pins(pinningDaemon);
