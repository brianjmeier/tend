/**
 * Where a daemon's diagnostics land, agreed across two languages.
 *
 * The shell (`native/tend-shell/src/desktop/daemon_log.rs`) opens this file in
 * append mode and hands it to the daemon child as stdout and stderr, so every
 * `console.error`, every worker's stderr and Bun's own crash output have one
 * place to go. The daemon (`apps/daemon/src/runtime/daemon-log.ts`) writes its
 * own lines to the same file and rotates it in place once it passes the size
 * below; the shell rotates by rename before a spawn. `tend diagnose` reads the
 * tail. Rust reads this file at compile time and pins its copy of the numbers
 * to these, so the two rotation rules cannot drift apart silently.
 *
 * Like `wire-vocabulary.ts`, this module imports nothing and decides nothing.
 */

/** The live log, under the daemon's state directory (`dirname(socketPath)`). */
export const DAEMON_LOG_FILENAME = "daemon.log"

/** A rotation happens once the live log reaches this many bytes. */
export const DAEMON_LOG_ROTATE_BYTES = 4 * 1024 * 1024

/** How many rotated generations are kept: `daemon.log.1` … `daemon.log.N`. */
export const DAEMON_LOG_GENERATIONS = 3
