import {
  actsFor,
  defineToolkit,
  findTendy,
  parsePlace,
  placeWords,
  refused,
} from "tend";

export default defineToolkit({
  id: "crew",
  name: "Crew",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    start: {
      says: "Starts a Tendy wearing a role, with a brief: inside the caller's own garden, or beside the caller in the garden it stands in.",
      input: { role: "string", brief: "string", place: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const place = parsePlace(input.place);
        if (place === null) return refused("invalid", placeWords(input.place));
        const parent =
          place === "beside" ? tend.caller.garden : actsFor(tend.caller);
        return tend.start({
          role: input.role,
          parent,
          name: null,
          brief: input.brief,
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        });
      },
    },
    takeRole: {
      says: "Changes the caller's own role to the one named.",
      input: { role: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.takeRole(input.role),
    },
    mail: {
      says: "Mails a Tendy the caller can see, named by its id or name.",
      input: { to: "string", body: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const roster = tend.roster();
        const to = findTendy(roster, input.to);
        if (to === null)
          return refused(
            {
              kind: "unknown",
              closest: roster.entries.map((entry) => entry.name),
            },
            `no Tendy goes by ${input.to}`,
          );
        return tend.mail(to.id, input.body);
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
