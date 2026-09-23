/**
 * Provider credentials (CFG-05): the names a station declares it reads from
 * its host's store, and whether it may write one back.
 */

import {
  isNonNullObject,
  refuseUnknownKeys,
  speakably,
  wellFormedName,
} from "./refusals"

/** A name alone reads; `writable: true` also lets this station write the
 *  value back — a refresh token that rotates. Read-only is the default. */
export type CredentialDeclaration = string | { name: string; writable?: boolean }

export type DeclaredCredential = { readonly name: string; readonly writable: boolean }

const DECLARATION_KEYS = ["name", "writable"]
const LIST_REFUSAL = "credentials must be a list of names or { name, writable } declarations."

const expectName = (name: unknown): string => {
  if (typeof name !== "string" || !wellFormedName.test(name)) {
    speakably(
      `The credential name ${JSON.stringify(name)} must be letters, digits, hyphens or underscores — no dots, no spaces.`,
    )
  }
  return name
}

const declaredOf = (entry: unknown): DeclaredCredential => {
  if (typeof entry === "string") return { name: expectName(entry), writable: false }
  if (!isNonNullObject(entry) || Array.isArray(entry)) speakably(LIST_REFUSAL)
  const name = expectName(entry.name)
  refuseUnknownKeys(entry, DECLARATION_KEYS, `The credential "${name}"`)
  if (entry.writable !== undefined && typeof entry.writable !== "boolean") {
    speakably(`The credential "${name}" writable must be true or false.`)
  }
  return { name, writable: entry.writable === true }
}

/** Every declaration proven and normalised, in the order it was written. */
export const expectCredentialDeclarations = (credentials: unknown): readonly DeclaredCredential[] => {
  if (!Array.isArray(credentials)) speakably(LIST_REFUSAL)
  const declared = credentials.map(declaredOf)
  const twice = declared.find((entry, index) =>
    declared.findIndex((other) => other.name === entry.name) !== index)
  if (twice !== undefined) speakably(`The credential "${twice.name}" is declared twice.`)
  return declared
}

export const credentialDeclarationsOf = (
  config: { readonly credentials?: readonly CredentialDeclaration[] },
): readonly DeclaredCredential[] =>
  config.credentials === undefined ? [] : expectCredentialDeclarations(config.credentials)
