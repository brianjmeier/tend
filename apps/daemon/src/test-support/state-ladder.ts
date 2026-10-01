import { STATE_DOCUMENT_SCHEMA_VERSION } from "../state/state-document-version"

/** Every rung a file at `version` climbs to reach today's: the versions they lift. */
export const versionsFrom = (version: number): number[] =>
  Array.from({ length: STATE_DOCUMENT_SCHEMA_VERSION - version }, (_, index) => version + index)
