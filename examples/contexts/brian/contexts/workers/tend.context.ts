import { createWorkflowProfile } from "./lib/workflow-profile";
import { createWorkersContext } from "./context";

export default createWorkersContext(createWorkflowProfile());
