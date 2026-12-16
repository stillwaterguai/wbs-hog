import type { Schedule, ScheduleInput, Task, TaskInput } from "@/lib/wbs";

export type DataMode = "feishu" | "demo";

export interface FieldMeta {
  id: string;
  name: string;
  type: number;
  isPrimary: boolean;
  options?: { id: string; name: string }[];
}

export interface TableMeta {
  id: string;
  name: string;
  fields: FieldMeta[];
}

export const TASK_FIELD_KEYS = [
  "code",
  "title",
  "parentId",
  "predecessorId",
  "owner",
  "status",
  "progress",
  "deliverable",
  "acceptance",
  "expanded",
  "sortOrder",
] as const;

export const SCHEDULE_FIELD_KEYS = [
  "taskId",
  "title",
  "startDate",
  "endDate",
  "kind",
  "color",
  "notes",
  "sortOrder",
] as const;

export type TaskFieldKey = (typeof TASK_FIELD_KEYS)[number];
export type ScheduleFieldKey = (typeof SCHEDULE_FIELD_KEYS)[number];

export interface FieldMapping {
  taskTableId: string;
  scheduleTableId: string;
  task: Record<TaskFieldKey, string>;
  schedule: Record<ScheduleFieldKey, string>;
}

export interface WorkspaceSnapshot {
  mode: DataMode;
  projectName: string;
  sourceLabel: string;
  tasks: Task[];
  schedules: Schedule[];
  catalog: TableMeta[];
  mapping: FieldMapping;
  needsConfiguration: boolean;
  configurationIssues: string[];
}

export type TaskPatch = Partial<TaskInput> & Pick<Partial<Task>, "expanded">;
export type SchedulePatch = Partial<ScheduleInput>;

export interface WorkspaceDataSource {
  readonly mode: DataMode;
  load(): Promise<WorkspaceSnapshot>;
  saveMapping(mapping: FieldMapping): Promise<void>;
  createTask(values: TaskInput, tasks: Task[]): Promise<Task>;
  updateTask(id: string, values: TaskPatch, tasks: Task[]): Promise<void>;
  deleteTask(id: string, tasks: Task[], schedules: Schedule[]): Promise<number>;
  createSchedule(values: ScheduleInput, schedules: Schedule[]): Promise<Schedule>;
  updateSchedule(id: string, values: SchedulePatch): Promise<void>;
  deleteSchedule(id: string): Promise<void>;
  subscribe(listener: () => void): () => void;
  resetDemo?(): Promise<void>;
}

export function emptyMapping(): FieldMapping {
  return {
    taskTableId: "",
    scheduleTableId: "",
    task: {
      code: "",
      title: "",
      parentId: "",
      predecessorId: "",
      owner: "",
      status: "",
      progress: "",
      deliverable: "",
      acceptance: "",
      expanded: "",
      sortOrder: "",
    },
    schedule: {
      taskId: "",
      title: "",
      startDate: "",
      endDate: "",
      kind: "",
      color: "",
      notes: "",
      sortOrder: "",
    },
  };
}
