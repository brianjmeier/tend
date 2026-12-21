import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./jobsection.signature";

export const JobSection = part({
  name: "JobSection",
  description:
    "One job of Tend's settings as a section headed by the job's name: what Tend shows for that job, then Home's settings of that job as rows, read live. job is a job's id: models, safety, pullRequests, gardens, machines, look, or one a toolkit declares. Drawn on the Settings page or a garden's board.",
  props: z.object({ job: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [JobSection("safety")])',
    narrow: false,
  },
});
