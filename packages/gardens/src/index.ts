export {
  addRegion,
  COMPONENTS,
  EDIT_KEYS,
  editTemplate,
  GRID_COLUMNS,
  moveRegion,
  parseTemplate,
  removeRegion,
  SHAPES,
  sourceKey,
  type BoardEdit,
  type ComponentName,
  type Edited,
  type GridArea,
  type Parsed,
  type Refused,
  type Region,
  type Shape,
  type SourceBinding,
  type SourceCatalogue,
  type SourceEntry,
  type Template,
} from "./template"
export { sourcesOf } from "./sources"
export { ScarfChip, Sprite, type SpriteSize } from "./sprite"
export { GardenBoard } from "./board"
export { GardenShell, type GardenShellHandle, type OpenTab } from "./shell"
export { answerOf, boardsOf, gardenSnapshotOf, rolesOffered, type Answer, type GardenSnapshot } from "./snapshot-boards"
export { STARTER_BOARDS } from "./starter-boards"
export type * from "./views"
