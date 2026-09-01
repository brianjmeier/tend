/** The crash-visible boundaries of one remote active-pair replacement.
 *
 * Each method is one separately acknowledged remote transaction step. A lost
 * SSH channel can therefore leave state only between these named boundaries;
 * the next locked recovery pass inventories that state before this sequence is
 * attempted again.
 */
export type ActivePairCandidateTransaction = {
  prepareGeneration(): Promise<void>
  writeManifestTemporary(): Promise<void>
  publishManifest(): Promise<void>
  moveActiveToPrevious(): Promise<void>
  promoteGeneration(): Promise<void>
}

export type ActivePairTransaction = ActivePairCandidateTransaction & {
  cleanPrevious(): Promise<void>
}

/** Publish a candidate while retaining the predecessor as rollback custody. */
export const prepareActivePairCandidate = async (
  transaction: ActivePairCandidateTransaction,
): Promise<void> => {
  await transaction.prepareGeneration()
  await transaction.writeManifestTemporary()
  await transaction.publishManifest()
  await transaction.moveActiveToPrevious()
  await transaction.promoteGeneration()
}

/** Existing all-at-once path retained until its caller moves to health commit. */
export const runActivePairTransaction = async (
  transaction: ActivePairTransaction,
): Promise<void> => {
  await prepareActivePairCandidate(transaction)
  await transaction.cleanPrevious()
}
