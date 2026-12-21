import { once } from "node:events";
import {
  ackBatcher,
  decodeChunk,
  encodePipeAck,
  encodeRouteControl,
  parseRouteControl,
  routeIdOf,
  signClaim,
} from "../packages/protocol/src/relay";
import { realWorld } from "../packages/world/src/real";

const { crypto } = realWorld();
export const FRAME_BYTES = 1040;
export const WARM_FRAMES = 512;
export const FRAMES = 4096;

const control = async (ws: WebSocket) => {
  const [message] = await once(ws, "message", {
    signal: AbortSignal.timeout(5000),
  });
  const frame = parseRouteControl(message.data);
  if (!frame) throw new Error("Expected a relay control");
  return frame;
};

export const forward = async (url: string) => {
  const key = await crypto.mint("sign");
  const route = await routeIdOf(crypto, key.public);
  if (!route) throw new Error("Missing route");
  const host = new URL(url).host;
  const base = `ws://${host}/r/${route}`;
  const endpoint = new WebSocket(`${base}/endpoint`);
  endpoint.binaryType = "arraybuffer";
  let phone: WebSocket | undefined;
  try {
    const challenge = await control(endpoint);
    if (challenge.t !== "challenge") throw new Error("Missing challenge");
    endpoint.send(
      encodeRouteControl(
        await signClaim(crypto, key, host, challenge.nonce, route),
      ),
    );
    if ((await control(endpoint)).t !== "hello")
      throw new Error("Claim failed");
    const opening = control(endpoint);
    const client = new WebSocket(`${base}/pipe`);
    phone = client;
    client.binaryType = "arraybuffer";
    const [opened] = await Promise.all([
      opening,
      once(client, "open", { signal: AbortSignal.timeout(5000) }),
    ]);
    if (opened.t !== "pipe-open") throw new Error("Missing pipe");
    const id = opened.id;
    endpoint.send(encodeRouteControl({ t: "pipe-admitted", id }));
    const received = ackBatcher((bytes) =>
      endpoint.send(encodeRouteControl({ t: "pipe-ack", id, bytes })),
    );
    const echoed = ackBatcher((bytes) => client.send(encodePipeAck(bytes)));
    const data = new Uint8Array(FRAME_BYTES);
    const sequence = new DataView(data.buffer);
    return await new Promise<number>((resolve, reject) => {
      let count = 0;
      let start = 0;
      const send = () => {
        sequence.setUint32(0, count);
        client.send(data);
      };
      const abort = () => reject(new Error("Relay pipe closed early"));
      client.onclose = endpoint.onclose = abort;
      endpoint.onmessage = (event) => {
        if (typeof event.data === "string") return;
        const chunk = decodeChunk(new Uint8Array(event.data));
        if (chunk?.id !== id) return reject(new Error("Wrong pipe"));
        received(chunk.data.length);
        endpoint.send(event.data);
      };
      client.onmessage = (event) => {
        if (typeof event.data === "string") return;
        if (
          event.data.byteLength !== FRAME_BYTES ||
          new DataView(event.data).getUint32(0) !== count
        )
          return reject(new Error("Wrong relay echo"));
        echoed(FRAME_BYTES);
        count++;
        if (count === WARM_FRAMES) start = performance.now();
        if (count === WARM_FRAMES + FRAMES)
          resolve((1000 * FRAMES) / (performance.now() - start));
        else send();
      };
      send();
    });
  } finally {
    phone?.close();
    endpoint.close();
  }
};
