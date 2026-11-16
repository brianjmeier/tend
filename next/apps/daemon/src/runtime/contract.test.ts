import { contract } from "../../../../packages/tend/src/testing/index"
import { commentingDaemon, daemonBench, proposingDaemon } from "./test-support/bench"

contract.calls(daemonBench)
contract.stores(daemonBench)
contract.listeners(daemonBench)
contract.taughtListeners(daemonBench)
contract.published(daemonBench)
contract.supervisors(daemonBench)
contract.supervisorListeners(daemonBench)
contract.briefs(daemonBench)
contract.tendies(daemonBench)
contract.places(daemonBench)
contract.roles(daemonBench)
contract.results(daemonBench)
contract.asks(daemonBench)
contract.proposals(proposingDaemon)
contract.comments(commentingDaemon)
