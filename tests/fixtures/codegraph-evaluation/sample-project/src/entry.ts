import { createTask } from "./task-service";

export async function startProject(name: string) {
  return createTask(name);
}
