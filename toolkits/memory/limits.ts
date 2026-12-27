// Producers with an ordered stream need to know which optional context
// Memory can store before they assign a sequence number.
export const ABOUT_AT_MOST = 120;
export const PATHS_AT_MOST = 50;
export const PATH_AT_MOST = 200;

const fits = (value: string, limit: number): boolean =>
  value.trim() !== "" && !/[\r\n]/.test(value) && [...value].length <= limit;

export const validTopic = (topic: string): boolean =>
  fits(topic, ABOUT_AT_MOST);
export const validPath = (path: string): boolean =>
  fits(path, PATH_AT_MOST) && !path.trim().startsWith("/");
