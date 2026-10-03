import { STATE_DOCUMENT_SCHEMA_VERSION } from "../state/state-document-version"

export const versionsFrom = (version: number): number[] =>
  Array.from({ length: STATE_DOCUMENT_SCHEMA_VERSION - version }, (_, index) => version + index)
