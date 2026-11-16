import { contract } from "../../../../packages/tend/src/testing/index"
import { daemonBench, proposingDaemon } from "./test-support/bench"

contract.calls(daemonBench)
contract.stores(daemonBench)
contract.listeners(daemonBench)
contract.published(daemonBench)
contract.supervisors(daemonBench)
contract.supervisorListeners(daemonBench)
contract.handOffs(daemonBench)
contract.briefs(daemonBench)
contract.tendies(daemonBench)
contract.asks(daemonBench)
contract.proposals(proposingDaemon)
