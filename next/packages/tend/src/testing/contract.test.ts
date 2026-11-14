import { contract, garden, type MakeBench } from "tend/testing"

const fake: MakeBench = (tools, roles) => garden({ tools, roles })

contract.calls(fake)
contract.stores(fake)
contract.rules(fake)
contract.briefs(fake)
