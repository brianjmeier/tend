import { clientContract } from "./contract"
import { fakeClient } from "./fake"

clientContract("the fake", async (scene) => ({ client: fakeClient(scene), close: async () => {} }))
