/**
 * The station's settings as `tend/settings` answers them. The daemon's bundle
 * build replaces this module with `export default <the station's settings.json>`;
 * here, in tests and type checks, no station stands, so it is empty.
 */

const values: Readonly<Record<string, unknown>> = {}
export default values
