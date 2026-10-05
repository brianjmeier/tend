/** Public-key-only initial machine door data. The home remains grant authority. */
import type { GatewayDocument } from "../phone/phone-gateway"

export const machinePhoneProjection = (
  gateway: Pick<GatewayDocument, "port" | "devices" | "grantRevision">,
): Readonly<{ enabled: true; port: number; devices: GatewayDocument["devices"]; grantRevision: number }> => {
  if (gateway.grantRevision !== undefined && (!Number.isSafeInteger(gateway.grantRevision) || gateway.grantRevision < 0)) throw new Error("The home phone grant revision is invalid.")
  const devices = gateway.devices.filter((device) => device.credential.kind === "publicKey")
  return { enabled: true, port: gateway.port, devices, grantRevision: gateway.grantRevision ?? 0 }
}
