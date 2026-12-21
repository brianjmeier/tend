import { SafetySection } from "../../../../../../packages/kit/src/parts/safetysection/safetysection";
import {
  TEND_JOBS,
  tendJobId,
} from "../../../../../../packages/protocol/src/index";
import { drawn } from "../drawing";
import { JobSectionOf } from "../jobsection/jobsection";
import { InSettings } from "../settings/opened";

export const DrawnSafetySection = drawn(SafetySection, () => (
  <InSettings>
    {(opened) => (
      <JobSectionOf
        opened={opened}
        job={tendJobId("safety")}
        name={TEND_JOBS.safety.name}
      />
    )}
  </InSettings>
));
