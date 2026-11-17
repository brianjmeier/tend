import { contract, garden, type Bench, type Garden, type MakeBench, type MakeCommentingBench, type MakeNamingBench, type MakeProposingBench } from "tend/testing"

const benchOf = (g: Garden): Bench => ({
  home: g.home,
  wear: g.wear,
  press: (call, input) => g.press(g.home).call(call, input),
  tendOf: g.tendOf,
  supervise: g.supervise,
  advance: g.advance,
  acted: g.acted,
  answer: g.answer,
  published: g.published,
  teach: g.isolate.teach,
  asks: () => g.record().asks,
})

const fake: MakeBench = (tools, roles): Bench => benchOf(garden({ tools, roles }))

contract.calls(fake)
contract.stores(fake)
contract.listeners(fake)
contract.taughtListeners(fake)
contract.published(fake)
contract.supervisors(fake)
contract.supervisorListeners(fake)
contract.briefs(fake)
contract.tendies(fake)
contract.places(fake)
contract.roles(fake)
contract.results(fake)
contract.asks(fake)

const naming: MakeNamingBench = async (tools, roles) => {
  const g = garden({ tools, roles })
  return { ...benchOf(g), proposedName: g.proposedName }
}

contract.naming(naming)

const proposing: MakeProposingBench = async (tools, roles) => {
  const g = garden({ tools, roles })
  return { home: g.home, wear: g.wear, press: (call, input) => g.press(g.home).call(call, input), board: g.board }
}

contract.proposals(proposing)

const commenting: MakeCommentingBench = async (tools, roles) => {
  const g = garden({ tools, roles })
  return { wear: g.wear, comment: g.comment, letters: async (tendy) => g.record().mails.filter((one) => one.to === tendy).map((one) => one.body) }
}

contract.comments(commenting)
