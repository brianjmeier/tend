import type { LinuxArtifactDescriptor } from "./artifact-generation"
import { bothFailures } from "./machine-failures"
import { sameActiveGenerationIdentity, type ActiveGenerationIdentity } from "./provision-activation-filesystem"

type PendingPhoneFacts = Readonly<{
  marker: "present" | "missing"
  activeIdentity: ActiveGenerationIdentity
  desiredDescriptor: LinuxArtifactDescriptor
}>

const runsDesired = (facts: PendingPhoneFacts): boolean => sameActiveGenerationIdentity(facts.activeIdentity, {
  runtimeDigest: facts.desiredDescriptor.runtime.sha256, runtimeBytes: facts.desiredDescriptor.runtime.bytes,
  bundleDigest: facts.desiredDescriptor.daemonBundle.sha256, bundleBytes: facts.desiredDescriptor.daemonBundle.bytes,
})

export const recoverPendingPhoneOrDeployInert = async <Facts extends PendingPhoneFacts>(input: Readonly<{
  prepare(): Promise<Facts>
  recover(facts: Facts): Promise<boolean>
  deployInert(): Promise<void>
}>): Promise<Readonly<{ facts: Facts; recovered: boolean }>> => {
  const facts = await input.prepare()
  try {
    return { facts, recovered: await input.recover(facts) }
  } catch (failure) {
    if (facts.marker !== "present" || runsDesired(facts)) throw failure
    try { await input.deployInert() }
    catch (deployFailure) {
      throw bothFailures(failure, deployFailure, "The phone activation recovery and the inert deploy under its marker both failed.")
    }
    throw failure
  }
}
