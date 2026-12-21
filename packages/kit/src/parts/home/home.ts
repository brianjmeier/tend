import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./home.signature";

export const Home = part({
  name: "Home",
  description:
    "Home's own place: a press with Tendy's face, small and still, its word, and how many Tendies wait on the person. It opens Home and is marked while Home itself is the garden in view, not a garden under it. A move that waits on Home is asked under it, to agree or refuse. In a Sidebar it sits under the wordmark and takes a garden dragged from the Gardens beside it, which asks to grow at the top level. It tells no Tendy.",
  props: z.object({ word: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Home("Home")])', narrow: true },
});
