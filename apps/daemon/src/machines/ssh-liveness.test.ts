import { expect, test } from "bun:test"

import { DEFAULT_HEARTBEAT_POLICY } from "../../../../packages/protocol/src/connection-state"
import { SSH_LIVENESS_OPTIONS, sshLivenessOptions } from "./machine-ssh"

test("every ssh carries the shared heartbeat policy: five seconds, dead at four misses, configurable", () => {
  expect(sshLivenessOptions(DEFAULT_HEARTBEAT_POLICY)).toEqual([
    "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=4", "-o", "ConnectTimeout=10",
  ])
  expect(SSH_LIVENESS_OPTIONS).toEqual(sshLivenessOptions(DEFAULT_HEARTBEAT_POLICY))
  expect(sshLivenessOptions({ intervalMs: 10_000, missesBeforeDead: 6 })).toEqual([
    "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=6", "-o", "ConnectTimeout=10",
  ])
})
