import { normalizeName } from "./text";

export function createTask(name: string) {
  return { id: normalizeName(name), state: "queued" as const };
}
