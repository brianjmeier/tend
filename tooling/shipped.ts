const SHIPPED = ["roles", "toolkits"];
const MADE_UP = /(\.test\.[a-z]+$)|(^|\/)[a-z-]*fixtures\.ts$/;

export const isShipped = (name: string): boolean =>
  SHIPPED.some((folder) => name.startsWith(`${folder}/`)) &&
  !MADE_UP.test(name);
