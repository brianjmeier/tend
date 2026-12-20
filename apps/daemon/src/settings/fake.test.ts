import { describe } from "bun:test";

import { secretStoreContract } from "./contract";
import { fakeSecretStore } from "./fake";

describe("the fake secret store", () => {
  secretStoreContract("fake", async () => fakeSecretStore());
});
