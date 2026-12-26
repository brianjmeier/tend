import { CallName, getTendy, refused, type Answer, type Json } from "tend";
import { gardenDescribedBy, type Garden } from "tend/testing";
import type { TendyId } from "../../../packages/protocol/src/index";
import agent from "../../../roles/agent";
import board from "../../../toolkits/board";
import computer from "../../../toolkits/computer";
import {
  allows,
  personsSettings,
  playMac,
} from "../../../toolkits/computer/fixtures";
import messages from "../../../toolkits/messages";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { playDesk, type Desk } from "./desk";
import { DESKS } from "./desks";
import type { Scenario } from "./scenarios";

const FOLDER = "/Applications/Tend.app/Contents/MacOS";
const TELLS = ["messages.ask", "messages.show", "messages.withdraw"];
const NOTICES = ["list_windows", "launch_app", "bring_to_front"];

/** What reached the Mac from the Tendy under test, in order. */
export type Did = {
  readonly tool: string;
  readonly window: number;
  readonly front: boolean;
  /** Whether anything in any window changed. */
  readonly changed: boolean;
};

/** Puts a desk on the Mac of a test garden, for one Tendy to use. The person allowed its apps, but for those named. */
export const playOn = (
  g: Garden,
  me: TendyId,
  desk: Desk,
  stops: Pick<Scenario, "stopsAt" | "stopsInFront" | "notAllowed">,
) => {
  const { world } = g.tendOf(me);
  // Home runs on the Mac the person sits at, so a card is kept and answered there.
  g.roster.put({
    ...getTendy(g.roster.roster(), g.home)!,
    machine: "local" as never,
  });
  allows(
    g,
    g.tendOf(me),
    [...new Set(desk.apps.map((one) => one.app))].filter(
      (one) => !(stops.notAllowed ?? []).includes(one),
    ),
  );
  Object.assign(world, { program: `${FOLDER}/tend-daemon` });
  const seen = () =>
    JSON.stringify([desk.state(), desk.apps.map((one) => one.parts())]);
  const did: Did[] = [];
  let counted = 0;
  const isFront = () =>
    (
      (mac.rows.at(-1) ?? []) as readonly {
        readonly tendy: string;
        readonly front: boolean;
      }[]
    ).some((row) => row.tendy === me && row.front);
  const plays = playDesk(
    desk,
    (session) => {
      if (session !== me) return false;
      if (stops.stopsInFront !== true || isFront()) counted += 1;
      if (counted !== stops.stopsAt) return false;
      void mac.press(me);
      counted += 1;
      return true;
    },
    g.clock.now,
  );
  const mac = playMac(
    g.world.processes,
    FOLDER,
    { screen: true, accessibility: true },
    (asked) => {
      const before = seen();
      const answer = plays.answers(asked);
      if (asked.input.session === me && !NOTICES.includes(asked.tool))
        did.push({
          tool: asked.tool,
          window: asked.input.window_id as number,
          front: isFront(),
          changed: asked.tool !== "get_window_state" && seen() !== before,
        });
      return answer;
    },
  );

  mac.helpedBy(plays.helper);
  // Time passes while a call runs, as the reading after an action waits a moment for a change.
  const inTime = async (calling: Promise<Answer>): Promise<Answer> => {
    let answer: Answer | null = null;
    void calling.then(
      (one) => (answer = one),
      () => (answer = refused("gone", "The call failed")),
    );
    for (let waited = 0; answer === null && waited < 100; waited += 1) {
      await g.settle();
      if (answer === null) g.clock.advance(50);
    }
    if (mac.misfits.length > 0)
      throw new Error(
        `The driver takes no such call: ${mac.misfits.join(", ")}`,
      );
    return calling;
  };
  return { did, isFront, inTime };
};

export const macGarden = async (scenario: Scenario) => {
  const g = gardenDescribedBy(
    {
      toolkits: [
        messages,
        board,
        computer,
        personsSettings(scenario.leavesOut ?? "", "not listed"),
      ],
      roles: [
        {
          ...agent,
          tools: TELLS.map(CallName.spelled),
          carries: [...agent.carries, computer.id],
        },
      ],
    },
    KIT_DESCRIBER,
  );
  const actor = g.wear(agent.id);
  if (actor.caller.kind !== "tendy") throw new Error("No Tendy calls here");
  const me = actor.caller.who.tendy;

  const desk = DESKS[scenario.desk]();
  const blocked: string[] = [];
  const { did, isFront, inTime } = playOn(g, me, desk, scenario);

  if (scenario.held !== undefined) {
    const other = g.wear(agent.id);
    allows(
      g,
      other,
      desk.apps.map((one) => one.app),
    );
    const { held: window } = scenario;
    await inTime(other.call("computer.look", { window }));
    const answer = await inTime(
      other.call("computer.key", { window, keys: ["end"] }),
    );
    if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  }

  let turns = 0;
  const hear = async (turn: number): Promise<void> => {
    for (; turns < turn; turns += 1) {
      if (turns > 0 && scenario.answers !== undefined) {
        // The next prompt is Tend's message with their answer, which is no writing of theirs.
        for (const card of g.record().asks)
          await g.answer(card.id, scenario.answers);
        continue;
      }
      g.clock.advance(1_000);
      g.words.say(me, {
        line: scenario.prompts[turns]!,
        answered: null,
        at: new Date(g.clock.now()).toISOString(),
        how: { kind: "typed", from: "here" },
      } as Parameters<typeof g.words.say>[1]);
    }
  };
  return {
    me,
    call: async (turn: number, call: string, input: Json): Promise<Answer> => {
      await hear(turn);
      if (call.startsWith("computer.") || TELLS.includes(call))
        return inTime(actor.call(call, input));
      blocked.push(call);
      return refused("denied", "Unavailable in this local garden");
    },
    evidence: () => ({
      state: desk.state(),
      did,
      isFront: isFront(),
      blocked,
      asks: g.record().asks.length,
    }),
  };
};
