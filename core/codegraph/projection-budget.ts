export const MIN_SOURCE_PROJECTION_FILES = 3;
export const MAX_SOURCE_PROJECTION_FILES = 10;
export const DEFAULT_SOURCE_PROJECTION_FILES = 6;

export function sourceProjectionFileLimit(value: unknown): number {
  if (value === undefined) return DEFAULT_SOURCE_PROJECTION_FILES;
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_SOURCE_PROJECTION_FILES || value > MAX_SOURCE_PROJECTION_FILES) {
    throw new Error(`源码定位条数必须是 ${MIN_SOURCE_PROJECTION_FILES}–${MAX_SOURCE_PROJECTION_FILES} 之间的整数。`);
  }
  return value;
}
