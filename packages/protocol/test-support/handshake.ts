import type { Cryptography, KeyPair } from "../../world/src/index";
import {
  daemonSeal,
  phoneHello,
  sealFingerprint,
  type Seal,
  type Welcomed,
} from "../src/seal";

export const welcomed = async (
  crypto: Cryptography,
  key: KeyPair,
  hello: Uint8Array,
): Promise<Welcomed> => {
  const daemon = await daemonSeal(crypto, key, hello);
  if (daemon.kind !== "welcomed") throw new Error(`refused: ${daemon.why}`);
  return daemon;
};

export const finishedOn = async (
  daemon: Welcomed,
  finished: Uint8Array,
): Promise<Seal> => {
  const sealed = await daemon.finish(finished);
  if (sealed.kind !== "opened") throw new Error(`refused: ${sealed.why}`);
  return sealed.seal;
};

export const shaken = async (
  crypto: Cryptography,
  key: KeyPair,
  phoneCrypto: Cryptography = crypto,
) => {
  const hello = await phoneHello(
    phoneCrypto,
    await sealFingerprint(crypto, key.public),
  );
  const daemon = await welcomed(crypto, key, hello.hello);
  const phone = await hello.finish(daemon.welcome);
  return {
    key,
    hello: hello.hello,
    welcome: daemon.welcome,
    finish: phone.finished,
    phone: phone.seal,
    daemon: await finishedOn(daemon, phone.finished),
  };
};
