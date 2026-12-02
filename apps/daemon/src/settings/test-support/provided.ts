import { settingsToolkits } from "../change"

export const SETTINGS_PROVIDED = settingsToolkits(() => {
  throw new Error("this test loads the settings tools beside the shipped roles and never calls them")
})
