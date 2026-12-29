import {
  contract,
  garden,
  type Bench,
  type Garden,
  type MakeBench,
  type MakeCommentingBench,
  type MakeNamingBench,
  type MakeListingBench,
  type MakeOwnCallsBench,
  type MakePressingBench,
  type MakeProposingBench,
  type PressingBench,
} from "tend/testing";

const benchOf = (g: Garden): Bench => ({
  home: g.home,
  wear: async (role) => {
    const tend = g.wear(role);
    await g.settle();
    return tend;
  },
  press: (call, input) => g.press(g.home).call(call, input),
  tendOf: g.tendOf,
  advance: g.advance,
  acted: g.acted,
  answer: g.answer,
  published: g.published,
  reading: g.reading,
  again: g.again,
  teach: g.isolate.teach,
  asks: () => g.record().asks,
  endTurn: g.endTurn,
  carry: async (garden, role, toolkit) => g.carry(garden, role, toolkit),
  letters: async (tendy) =>
    g
      .record()
      .mails.filter((one) => one.to === tendy)
      .map((one) => one.body),
  senders: async (tendy) =>
    g
      .record()
      .mails.filter((one) => one.to === tendy)
      .map((one) => one.by),
  fyis: async (tendy) =>
    g
      .record()
      .fyis.filter((one) => one.to === tendy)
      .map((one) => one.body),
  restart: async () => g.restart(),
  noted: (tendy) =>
    g
      .record()
      .notes.filter((one) => one.tendy === tendy)
      .map((one) => one.words),
  setListeners: g.setListeners,
});

const fake: MakeBench = (toolkits, roles): Bench =>
  benchOf(garden({ toolkits, roles }));

contract.calls(fake);
contract.nestedCalls(fake);
contract.stores(fake);
contract.listeners(fake);
contract.taughtListeners(fake);
contract.published(fake);
contract.supervisors(fake);
contract.briefs(fake);
contract.tendies(fake);
contract.places(fake);
contract.roles(fake);
contract.results(fake);
contract.asks(fake);
contract.gardens(fake);
contract.handing(fake);

const owning: MakeOwnCallsBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  const { wear, tendOf } = benchOf(g);
  return {
    home: g.home,
    choose: g.choose,
    wear,
    tendOf,
    own: g.own,
    unload: g.unload,
    offered: (tendy) =>
      g.roster
        .roster()
        .entries.filter((one) => one.id === tendy)
        .flatMap((entry) => g.holds(entry).tools.map((one) => one.call)),
  };
};

const fetchingGarden: contract.MakeFetchingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    wear: (role) => g.wear(role),
    tendOf: g.tendOf,
    choose: g.choose,
    clone: async (remote) => {
      g.clone(remote);
      g.world.processes.scriptArgs("git", ["fetch"], {
        kind: "ends",
        output: {
          exit: { kind: "code", code: 0 },
          stdout: new Uint8Array(),
          stderr: new Uint8Array(),
        },
      });
    },
    chooseFor: async (garden, repository) => {
      g.clone(repository);
      const chose = await g.tendOf(garden).chooseRepository("own", repository);
      if (chose.kind !== "done") throw new Error(JSON.stringify(chose));
    },
  };
};

contract.fetching(fetchingGarden);
contract.pins(async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    stand: async (role, remote) => {
      g.choose("repository", remote);
      return g.wear(role);
    },
    tendOf: g.tendOf,
    offer: async (remote) => g.offer(remote),
    standsAt: async (tendy) => g.standsAt(tendy),
  };
});
contract.ownActs(async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  const { wear, advance, acted } = benchOf(g);
  return {
    processes: g.world.processes,
    http: g.world.http,
    wear,
    advance,
    acted,
  };
});
contract.keptCommands(async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return { ...benchOf(g), choose: g.choose };
});
contract.programTools(owning);
contract.refusedCalls(owning);
contract.recentCalls(fake);

const troubled: contract.MakeTroublesBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return { ...benchOf(g), trouble: g.trouble };
};

contract.troubles(troubled);

const naming: MakeNamingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return { ...benchOf(g), proposedName: g.proposedName };
};

contract.naming(naming);

const proposing: MakeProposingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    home: g.home,
    wear: g.wear,
    press: (call, input) => g.press(g.home).call(call, input),
    board: g.board,
    startFrom: async (garden, role, component) =>
      g.startFrom(garden, role, component),
  };
};

contract.proposals(proposing);
contract.boardStarts(proposing);
contract.boardReads(proposing);

const commenting: MakeCommentingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    wear: g.wear,
    comment: g.comment,
    letters: async (tendy) =>
      g
        .record()
        .mails.filter((one) => one.to === tendy)
        .map((one) => one.body),
  };
};

contract.comments(commenting);

const pressingOf = (g: Garden): PressingBench => ({
  home: g.home,
  wear: g.wear,
  press: (call, input) => g.press(g.home).call(call, input),
  pressOn: g.pressOn,
  tellOn: g.tellOn,
  endTurn: g.endTurn,
  letters: async (tendy) =>
    g
      .record()
      .mails.filter((one) => one.to === tendy)
      .map((one) => one.body),
  pressed: async (tendy) =>
    g
      .record()
      .presses.filter((one) => one.garden === tendy)
      .map((one) => one.kept),
  drawnOn: async (tendy) =>
    g
      .record()
      .draws.filter((one) => one.on === tendy)
      .map((one) => ({ region: one.region, view: one.view, made: one.made })),
});

const pressingFake: MakePressingBench = async (toolkits, roles) =>
  pressingOf(garden({ toolkits, roles }));

contract.pressing(pressingFake);

const listingFake: MakeListingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    ...pressingOf(g),
    advance: g.advance,
    reading: g.reading,
    lock: async (tendy) => g.lock(tendy),
  };
};

contract.listedPresses(listingFake);

const machining: contract.MakeMachinesBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return { wear: benchOf(g).wear, link: g.link };
};

contract.machinesRead(machining);
