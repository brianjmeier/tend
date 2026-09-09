/**
 * Stable authored-PR work-rule surface.
 *
 * Keep callers on this facade while the model, ordered registry and strict
 * wire decoding remain independently readable and testable.
 */

export * from "./pr-work-rule-model";
export * from "./pr-work-rule-registry";
export * from "./pr-work-rule-decode";
