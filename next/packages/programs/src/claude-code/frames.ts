import type { Delivery } from "../index"

export const promptFrame = (delivery: Delivery): string =>
  JSON.stringify({
    type: "user",
    message: {
      role: "user",
      content: [
        { type: "text", text: delivery.text },
        ...delivery.images.map((image) => ({ type: "image", source: { type: "base64", media_type: image.mimeType, data: image.base64 } })),
      ],
    },
  })

export const interruptFrame = (request: string): string =>
  JSON.stringify({ type: "control_request", request_id: request, request: { subtype: "interrupt" } })
