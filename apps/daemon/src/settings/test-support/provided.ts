import { modelToolkits } from "../../registry/provided";
import { viewsToolkit } from "../../boards/views";
import { modelsToolkit } from "../../catalogs/again";
import { lookToolkit } from "../../overlay/look";
import { signInToolkit } from "../../secrets/sign-in";
import { phoneToolkit } from "../../phone/errands";
import { settingsToolkits } from "../change";

const NEVER_CALLED =
  "this test loads the tools Tend derives from its procedures beside the shipped roles and never calls them";

const unavailable = (): never => {
  throw new Error(NEVER_CALLED);
};
export const DERIVED_PROVIDED = [
  ...modelToolkits({ modelOptions: unavailable, modelPick: unavailable }),
  ...settingsToolkits(() => {
    throw new Error(NEVER_CALLED);
  }),
  signInToolkit(() => {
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
  phoneToolkit(() => {
    throw new Error(NEVER_CALLED);
  }),
];
