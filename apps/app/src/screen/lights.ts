import placed from "../../../../native/shell/lights.json";

export type Lights = {
  readonly left: number;
  readonly middle: number;
  readonly lift: number;
  readonly clear: number;
};

export const LIGHTS: Lights = placed;
