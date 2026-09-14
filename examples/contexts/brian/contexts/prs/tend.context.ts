import { createWorkflowProfile } from "./lib/workflow-profile";
import { createPrsContext } from "./context";

export default createPrsContext(createWorkflowProfile());
