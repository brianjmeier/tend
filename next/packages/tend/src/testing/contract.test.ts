import { contract, garden, type Bench, type MakeBench, type MakeCommentingBench, type MakeProposingBench } from "tend/testing"

const fake: MakeBench = (tools, roles): Bench => {
  const g = garden({ tools, roles })
  return {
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
    handOffs: async () => g.record().handOffs,
  }
}

contract.calls(fake)
contract.stores(fake)
contract.listeners(fake)
contract.taughtListeners(fake)
contract.published(fake)
contract.supervisors(fake)
contract.supervisorListeners(fake)
contract.handOffs(fake)
contract.briefs(fake)
contract.tendies(fake)
contract.places(fake)
contract.asks(fake)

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
