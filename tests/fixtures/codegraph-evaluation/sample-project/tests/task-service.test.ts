import { createTask } from "../src/task-service";

if (createTask("Example Task").id !== "example-task") throw new Error("normalization failed");
