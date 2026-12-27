import {
  ProgramName,
  PERSON,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import { FOUR_IMAGES } from "../../../../../packages/programs/src/attachments";
import { NONE, type Running } from "../../../../../packages/programs/src/index";
import { fakeWorld, FAKE_START } from "../../../../../packages/world/src/fake";
import { attached } from "../../attached/index";
import { conversations, routeNamesOf } from "../../turns/index";

// Hold the provider's receipt separately from the end of the turn. The next
// generator pull acknowledges that the real owner processed the prior event.
export async function approvalTurn(tendy: TendyId) {
  const fake = fakeWorld(FAKE_START);
  const life = new AbortController();
  const close = Promise.withResolvers<void>();
  const reports: string[] = [];
  const under = "/bench/turns";
  const turns = conversations(
    fake.world,
    under,
    attached(fake.world, under),
    async () => null,
    {
      reminded: () => true,
      forking: () => false,
      signedOut: () => false,
      paced: () => false,
      waitsFor: (_tendy, why) => why,
    },
    (name) => name,
    life.signal,
    () => {},
    async () => "no switches",
    () => {},
    (what, error) => reports.push(what + " " + String(error)),
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    (_name, work) => work(),
  );
  const open = async () => {
    const offered = Promise.withResolvers<void>();
    const accepted = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const interrupted = Promise.withResolvers<void>();
    const end = Promise.withResolvers<void>();
    const ended = Promise.withResolvers<void>();
    const running: Running = {
      recheckBackground: async () => {},
      deliver: async () => {
        offered.resolve();
        await accepted.promise;
        return { kind: "taken" };
      },
      events: async function* () {
        await Promise.race([accepted.promise, close.promise]);
        if (life.signal.aborted) return;
        yield { kind: "turn-started" };
        started.resolve();
        await Promise.race([end.promise, close.promise]);
        if (life.signal.aborted) return;
        yield { kind: "turn-ended" };
        ended.resolve();
        await close.promise;
      },
      stop: async () => {
        interrupted.resolve();
        return { kind: "accepted" };
      },
      answer: async () => ({ kind: "not-waiting", why: "no questions" }),
      compact: async () => ({ kind: "gone" }),
    };
    const conversation = turns.open(tendy, running, NONE, FOUR_IMAGES, {
      program: ProgramName.spelled("fake"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    });
    await turns.drain();
    return {
      conversation,
      interrupted: interrupted.promise,
      offer: async () => {
        const sending = conversation.deliver({
          by: PERSON,
          kind: "words",
          words: "put the jam away",
          id: null,
          goes: "now",
          pointed: [],
          files: [],
          letter: null,
          pressed: null,
          from: "here",
          seen: null,
        });
        await offered.promise;
        return async () => {
          accepted.resolve();
          await started.promise;
          return sending;
        };
      },
      finish: () => {
        end.resolve();
        return ended.promise;
      },
    };
  };
  return {
    fake,
    turns,
    owner: await open(),
    open,
    reports,
    stop: async () => {
      life.abort();
      close.resolve();
      await turns.drain();
    },
  };
}
