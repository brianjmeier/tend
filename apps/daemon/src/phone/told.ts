import type {
  SealReadBroken,
  SealRefusal,
} from "../../../../packages/protocol/src/seal";

export const TOLD = {
  sealLate: "the pipe did not seal in time",
  sealBroken: "the seal is broken",
  strangerBody: "a phone that has not proved itself sends no body",
  idInUse: "a request reused an id still in use",
  strayBytes: "bytes for no request that waits for them",
  tooMuchAtOnce: "the phone sent more at once than the door holds",
  revoked: "this phone's pairing was revoked",
  lineDone: "this line is done",
  notAControl: "a control that is not one",
  proveLate: "the phone did not prove itself in time",
  unclaimed: "the route is not claimed on this line yet",
  pipesFull: "this daemon holds no more pipes on its route now",
  unread: "more was sent on this pipe than the daemon holds unread",
  challengedTwice: "the relay challenged this daemon twice on one line",
  relaySilent: "the relay stopped answering",
  greetLate: "the relay did not greet in time",
  claimUnsigned: "the claim could not be signed",
  anotherLine: "another line to the relay is open",
  phoneOff: "the phone is off",
  notAHello: "not a hello this seal knows",
  otherDaemon: "the phone expects another daemon",
  notAKey: "the hello's key is not one",
  notAFinish: "not a finish this seal knows",
  tooShort: "The seal is broken: a frame too short to be sealed.",
  tooLarge: "The seal is broken: a frame larger than the seal carries.",
  notNext:
    "The seal is broken: a frame that is not the next one from the other end.",
  noEndMark: "The seal is broken: a frame with no end mark.",
  notAFrame: "a frame that is not one",
} as const;

export type ToldRelay = (typeof TOLD)[keyof typeof TOLD];

export type ToldCode = 1000 | 1001 | 1013 | 4400 | 4403 | 4408 | 4413 | 4429;

type Closed<Listed, Any> = [Any] extends [Listed]
  ? "what a daemon tells a relay is a closed list, and this one is open"
  : true;

type Holds<Listed, Said> = [Said] extends [Listed]
  ? true
  : "the seal says words the list does not hold";

true satisfies Closed<ToldRelay, string>;
true satisfies Closed<ToldCode, number>;
true satisfies Holds<ToldRelay, SealRefusal | SealReadBroken>;
