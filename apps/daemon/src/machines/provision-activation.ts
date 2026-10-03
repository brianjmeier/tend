export type ActivePairCandidateStage = {
  prepareGeneration(): Promise<void>
  writeManifestTemporary(): Promise<void>
  publishManifest(): Promise<void>
}

export type ActivePairCandidateActivation = {
  moveActiveToPrevious(): Promise<void>
  promoteGeneration(): Promise<void>
}

export type ActivePairCandidateTransaction = ActivePairCandidateStage &
  ActivePairCandidateActivation

export type ActivePairTransaction = ActivePairCandidateTransaction & {
  cleanPrevious(): Promise<void>
}

export type ActivePairActivationFailure =
  Readonly<{ phase: "activation"; cause: unknown }>

export type HealthCheckedActivePairActivation<StartReceipt> =
  ActivePairCandidateActivation & {
    markStartIntent(): Promise<void>
    startCandidate(): Promise<StartReceipt>
    proveCandidate(receipt: StartReceipt): Promise<void>
    rollbackCandidate(
      failure: ActivePairActivationFailure,
    ): Promise<void>
    cleanPrevious(): Promise<void>
  }

export type HealthCheckedActivePairResult = Readonly<{
  maintenanceFailure?: unknown
}>

export const stageActivePairCandidate = async (
  transaction: ActivePairCandidateStage,
): Promise<void> => {
  await transaction.prepareGeneration()
  await transaction.writeManifestTemporary()
  await transaction.publishManifest()
}

export const activateActivePairCandidate = async (
  transaction: ActivePairCandidateActivation,
): Promise<void> => {
  await transaction.moveActiveToPrevious()
  await transaction.promoteGeneration()
}

export const prepareActivePairCandidate = async (
  transaction: ActivePairCandidateTransaction,
): Promise<void> => {
  await stageActivePairCandidate(transaction)
  await activateActivePairCandidate(transaction)
}

export const runActivePairTransaction = async (
  transaction: ActivePairTransaction,
): Promise<void> => {
  await prepareActivePairCandidate(transaction)
  await transaction.cleanPrevious()
}

export const runHealthCheckedActivePairActivation = async <StartReceipt>(
  transaction: HealthCheckedActivePairActivation<StartReceipt>,
): Promise<HealthCheckedActivePairResult> => {
  try {
    await activateActivePairCandidate(transaction)
  } catch (primaryFailure) {
    try {
      await transaction.rollbackCandidate({ phase: "activation", cause: primaryFailure })
    } catch (rollbackFailure) {
      throw new AggregateError(
        [primaryFailure, rollbackFailure],
        "The active candidate and its availability rollback both failed.",
      )
    }
    throw primaryFailure
  }
  await transaction.markStartIntent()
  const receipt = await transaction.startCandidate()
  await transaction.proveCandidate(receipt)
  try {
    await transaction.cleanPrevious()
    return {}
  } catch (maintenanceFailure) {
    return { maintenanceFailure }
  }
}
