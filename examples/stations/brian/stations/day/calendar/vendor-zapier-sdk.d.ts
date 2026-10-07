import type { ZapierCalendarClient } from './zapier-station'
type DaySdk = Omit<ZapierCalendarClient, 'close'>
export declare function createZapierSdk(options: { credentials: { type: 'client_credentials'; clientId: string; clientSecret: string }; fetch: typeof globalThis.fetch; maxNetworkRetries: number; approvalMode: 'throw' }): DaySdk
export declare function disposeSdk(sdk: DaySdk, options: { exitCode: number }): Promise<void>
export declare function isZapierAuthenticationError(error: unknown): boolean
export declare function isZapierTimeoutError(error: unknown): boolean
