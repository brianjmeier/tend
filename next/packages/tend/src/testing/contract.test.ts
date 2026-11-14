import { contract, garden, type Bench, type MakeBench } from "tend/testing"

const fake: MakeBench = (tools, roles): Bench => {
  const g = garden({ tools, roles })
  return {
    wear: g.wear,
    tendOf: g.tendOf,
    supervise: g.supervise,
    advance: g.advance,
    acted: g.acted,
    answer: g.answer,
    published: g.published,
    teach: g.isolate.teach,
    asks: () => g.record().asks,
  }
}

contract.calls(fake)
contract.stores(fake)
contract.listeners(fake)
contract.published(fake)
contract.supervisors(fake)
contract.handOffs(fake)
contract.briefs(fake)
