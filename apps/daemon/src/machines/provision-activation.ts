/** The crash-visible boundaries of one remote active-pair replacement.
 *
 * Each method is one separately acknowledged remote transaction step. A lost
 * SSH channel can therefore leave state only between these named boundaries;
 * the next locked recovery pass inventories that state before this sequence is
 * attempted again.
 */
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

export type ActivePairActivationFailure<StartReceipt> =
  /** Activation and ambiguous start failures have no trusted process receipt;
   * rollback must re-observe exact service and filesystem state. */
  | Readonly<{ phase: "activation" | "start"; cause: unknown }>
  | Readonly<{ phase: "health"; cause: unknown; receipt: StartReceipt }>

export type HealthCheckedActivePairActivation<StartReceipt> =
  ActivePairCandidateActivation & {
    startCandidate(): Promise<StartReceipt>
    proveCandidate(receipt: StartReceipt): Promise<void>
    rollbackCandidate(
      failure: ActivePairActivationFailure<StartReceipt>,
    ): Promise<void>
    cleanPrevious(): Promise<void>
  }

export type HealthCheckedActivePairResult = Readonly<{
  maintenanceFailure?: unknown
}>

/** Publish a complete candidate without changing the standing active pair. */
export const stageActivePairCandidate = async (
  transaction: ActivePairCandidateStage,
): Promise<void> => {
  await transaction.prepareGeneration()
  await transaction.writeManifestTemporary()
  await transaction.publishManifest()
}

/** Cross the availability boundary while retaining predecessor custody. */
export const activateActivePairCandidate = async (
  transaction: ActivePairCandidateActivation,
): Promise<void> => {
  await transaction.moveActiveToPrevious()
  await transaction.promoteGeneration()
}

/** Publish a candidate while retaining the predecessor as rollback custody. */
export const prepareActivePairCandidate = async (
  transaction: ActivePairCandidateTransaction,
): Promise<void> => {
  await stageActivePairCandidate(transaction)
  await activateActivePairCandidate(transaction)
}

/** Existing all-at-once path retained until its caller moves to health commit. */
export const runActivePairTransaction = async (
  transaction: ActivePairTransaction,
): Promise<void> => {
  await prepareActivePairCandidate(transaction)
  await transaction.cleanPrevious()
}

/** Cross one staged generation's availability boundary with explicit start custody. */
export const runHealthCheckedActivePairActivation = async <StartReceipt>(
  transaction: HealthCheckedActivePairActivation<StartReceipt>,
): Promise<HealthCheckedActivePairResult> => {
  let phase: "activation" | "start" | "health" = "activation"
  let receipt!: StartReceipt
  try {
    await activateActivePairCandidate(transaction)
    phase = "start"
    receipt = await transaction.startCandidate()
    phase = "health"
    await transaction.proveCandidate(receipt)
  } catch (primaryFailure) {
    try {
      await transaction.rollbackCandidate(
        phase === "health"
          ? { phase, cause: primaryFailure, receipt }
          : { phase, cause: primaryFailure },
      )
    } catch (rollbackFailure) {
      throw new AggregateError(
        [primaryFailure, rollbackFailure],
        "The active candidate and its availability rollback both failed.",
      )
    }
    throw primaryFailure
  }
  try {
    await transaction.cleanPrevious()
    return {}
  } catch (maintenanceFailure) {
    return { maintenanceFailure }
  }
}
