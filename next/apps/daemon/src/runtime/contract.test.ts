import { test } from "bun:test"

import { contract } from "../../../../packages/tend/src/testing/index"
import { daemonBench, proposingDaemon } from "./test-support/bench"

contract.calls(daemonBench)
contract.stores(daemonBench)
contract.supervisors(daemonBench)
contract.handOffs(daemonBench)
contract.briefs(daemonBench)
contract.tendies(daemonBench)
contract.asks(daemonBench)
contract.proposals(proposingDaemon)

const SUPERVISOR_LISTENERS = "waits on the daemon running a picked supervisor's listeners, which the listeners module does not, with tend.covered and tendies.supervise taking a role that only listens"

test.todo(`supervisor listeners > a supervisor's listener reads the Tendies it covers: ${SUPERVISOR_LISTENERS}`, () => {
  throw new Error(SUPERVISOR_LISTENERS)
})
