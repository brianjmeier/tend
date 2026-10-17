export const recoverPendingPhoneOrDeployInert = async <Facts extends Readonly<{ marker: "present" | "missing" }>>(input: Readonly<{
  prepare(): Promise<Facts>
  recover(facts: Facts): Promise<boolean>
  deployInert(): Promise<void>
}>): Promise<Readonly<{ facts: Facts; recovered: boolean }>> => {
  const facts = await input.prepare()
  try {
    return { facts, recovered: await input.recover(facts) }
  } catch (failure) {
    if (facts.marker !== "present") throw failure
    try { await input.deployInert() }
    catch (deployFailure) {
      throw new AggregateError([failure, deployFailure], "The phone activation recovery and the inert deploy under its marker both failed.")
    }
    throw failure
  }
}
