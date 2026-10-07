export interface GoogleCloudAuthenticationPort {
  readonly login: () => Promise<void>
}
