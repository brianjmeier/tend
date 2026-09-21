/**
 * `@tend/protocol` — the wire: everything the daemon, the shells, the relay
 * and the phone agree on, re-exported from the module that owns it. Import a
 * module directly when you want one thing; import the barrel when you want
 * the vocabulary whole.
 */
export * from "./attachment-wire"
export * from "./backoff"
export * from "./bounded-body"
export * from "./bounded-response"
export * from "./build-version"
export * from "./client"
export * from "./compaction-status"
export * from "./connection-state"
export * from "./context-observation"
export * from "./context-view-surface"
export * from "./conversation-pages"
export * from "./daemon-identity"
export * from "./daemon-log"
export * from "./deadline"
export * from "./decode"
export * from "./diagnostic-context"
export * from "./errors"
export * from "./frames"
export * from "./phone-gateway-wire"
export * from "./presentation"
export * from "./relay-routes"
export * from "./request-limits"
export * from "./station-refusals"
export * from "./stream-envelope"
export * from "./stream-objects"
export * from "./timers"
export * from "./trace-record"
export * from "./wire-vocabulary"
