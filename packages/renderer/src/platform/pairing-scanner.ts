/** The mobile shell lends one handoff to its bundled pairing camera. */
export type PairingScanner = (initialCode?: string) => Promise<unknown>
let installed: PairingScanner | undefined

export const installPairingScanner = (scanner?: PairingScanner): void => { installed = scanner }
export const pairingScanner = (): PairingScanner | undefined => installed
