import { createWorkflowProfile } from "./lib/workflow-profile";
import { createShellsContext } from "./context";

export default createShellsContext(createWorkflowProfile());
