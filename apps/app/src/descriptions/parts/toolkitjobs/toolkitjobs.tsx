import { ToolkitJobs } from "../../../../../../packages/kit/src/parts/toolkitjobs/toolkitjobs";
import { tendJobOf } from "../../../../../../packages/protocol/src/index";
import { drawn } from "../drawing";
import { JobSectionOf, useJobsListed } from "../jobsection/jobsection";
import { InSettings, type Opened } from "../settings/opened";

function ToolkitJobsOf(opened: Opened) {
  return useJobsListed(opened.at)
    .filter((job) => tendJobOf(job.id) === null)
    .map((job) => (
      <JobSectionOf key={job.id} opened={opened} job={job.id} name={job.name} />
    ));
}

export const DrawnToolkitJobs = drawn(ToolkitJobs, () => (
  <InSettings>{(opened) => <ToolkitJobsOf {...opened} />}</InSettings>
));
