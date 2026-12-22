import { viewsToolkit } from "../../boards/views";
import { modelsToolkit } from "../../catalogs/again";
import { lookToolkit } from "../../overlay/look";
import { settingsToolkits } from "../change";

const NEVER_CALLED =
  "this test loads the tools Tend derives from its procedures beside the shipped roles and never calls them";

export const DERIVED_PROVIDED = [
  ...settingsToolkits(() => {
    throw new Error(NEVER_CALLED);
  }),
  viewsToolkit(() => {
    throw new Error(NEVER_CALLED);
  }),
  modelsToolkit(() => {
    throw new Error(NEVER_CALLED);
  }),
  lookToolkit(() => {
    throw new Error(NEVER_CALLED);
  }),
];
