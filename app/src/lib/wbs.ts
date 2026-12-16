import { daysBetween, nextWorkingDate, parseDate, workingDaysBetween } from "./date";

export type RecordId = string;
export type TaskStatus = "todo" | "active" | "done" | "risk";
export type ScheduleKind = "planned" | "actual" | "milestone";
export type ScheduleColor = "lime" | "charcoal" | "sage" | "terracotta" | "blue";

export interface Task {
  id: RecordId;
  parentId: RecordId | null;
  predecessorId: RecordId | null;
  code: string;
  title: string;
  owner: string;
  deliverable: string | null;
  acceptance: string | null;
  status: TaskStatus;
  progress: number;
  sortOrder: number;
  expanded: boolean;
}

export interface Schedule {
  id: RecordId;
  taskId: RecordId;
  title: string;
  startDate: string;
  endDate: string;
  kind: ScheduleKind;
  color: ScheduleColor;
  notes: string | null;
  sortOrder: number;
}

export type ScheduleInput = Pick<
  Schedule,
  "taskId" | "title" | "startDate" | "endDate" | "kind" | "color" | "notes"
>;
export type TaskInput = Pick<
  Task,
  "title" | "owner" | "status" | "progress" | "deliverable" | "acceptance"
> & {
  parentId: RecordId | null;
  predecessorId: RecordId | null;
};

export interface VisibleTask {
  task: Task;
  depth: number;
  hasChildren: boolean;
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "未开始",
  active: "进行中",
  done: "已完成",
  risk: "有风险",
};

export const STATUS_VALUES: Record<TaskStatus, string> = {
  todo: "todo",
  active: "active",
  done: "done",
  risk: "risk",
};

export const KIND_LABELS: Record<ScheduleKind, string> = {
  planned: "计划",
  actual: "实际",
  milestone: "里程碑",
};

export const COLOR_LABELS: Record<ScheduleColor, string> = {
  lime: "青柠",
  charcoal: "炭黑",
  sage: "灰绿",
  terracotta: "陶土",
  blue: "雾蓝",
};

function compareTasks(a: Task, b: Task) {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.code.localeCompare(b.code, undefined, { numeric: true });
}

export function flattenTasks(tasks: Task[], filteredIds?: Set<RecordId>): VisibleTask[] {
  const byParent = new Map<RecordId | null, Task[]>();
  for (const task of tasks) {
    const key = task.parentId ?? null;
    byParent.set(key, [...(byParent.get(key) ?? []), task]);
  }
  byParent.forEach((items) => items.sort(compareTasks));
  const result: VisibleTask[] = [];
  const walk = (parentId: RecordId | null, depth: number) => {
    for (const task of byParent.get(parentId) ?? []) {
      if (filteredIds && !filteredIds.has(task.id)) continue;
      const hasChildren = (byParent.get(task.id) ?? []).some(
        (child) => !filteredIds || filteredIds.has(child.id),
      );
      result.push({ task, depth, hasChildren });
      if (task.expanded || filteredIds) walk(task.id, depth + 1);
    }
  };
  walk(null, 0);
  return result;
}

export function descendantIds(tasks: Task[], taskId: RecordId) {
  const ids = new Set<RecordId>([taskId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of tasks) {
      if (task.parentId && ids.has(task.parentId) && !ids.has(task.id)) {
        ids.add(task.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function matchingTaskIds(tasks: Task[], query: string, status: string) {
  if (!query.trim() && status === "all") return undefined;
  const normalized = query.trim().toLowerCase();
  const matches = new Set(
    tasks
      .filter((task) => {
        const matchesText = !normalized || `${task.code}${task.title}${task.owner}`.toLowerCase().includes(normalized);
        return matchesText && (status === "all" || task.status === status);
      })
      .map((task) => task.id),
  );
  for (const task of tasks) {
    if (!matches.has(task.id)) continue;
    let parentId = task.parentId;
    while (parentId) {
      matches.add(parentId);
      parentId = tasks.find((candidate) => candidate.id === parentId)?.parentId ?? null;
    }
  }
  return matches;
}

export function schedulesForTaskTree(tasks: Task[], schedules: Schedule[], taskId: RecordId) {
  const ids = descendantIds(tasks, taskId);
  return schedules.filter((schedule) => ids.has(schedule.taskId));
}

export function scheduleLanes(items: Schedule[]) {
  const sorted = [...items].sort((a, b) =>
    a.startDate === b.startDate ? a.id.localeCompare(b.id) : a.startDate.localeCompare(b.startDate),
  );
  const laneEnds: string[] = [];
  const lanes = new Map<RecordId, number>();
  for (const item of sorted) {
    let lane = laneEnds.findIndex((end) => end < item.startDate);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.endDate;
    lanes.set(item.id, lane);
  }
  return { lanes, count: Math.max(1, laneEnds.length) };
}

export function taskDateRange(items: Schedule[]) {
  if (!items.length) return null;
  const start = items.reduce((min, item) => item.startDate < min ? item.startDate : min, items[0].startDate);
  const end = items.reduce((max, item) => item.endDate > max ? item.endDate : max, items[0].endDate);
  return { start, end, days: daysBetween(parseDate(start), parseDate(end)) + 1 };
}

export interface DependencyIssue {
  taskId: RecordId;
  predecessorId: RecordId;
  predecessorTitle: string;
  expectedStart: string;
  actualStart: string;
}

export function dependencyIssue(
  task: Task,
  tasks: Task[],
  schedules: Schedule[],
  weekendWork: boolean,
): DependencyIssue | null {
  if (!task.predecessorId) return null;
  const predecessor = tasks.find((item) => item.id === task.predecessorId);
  if (!predecessor) return null;
  const predecessorRange = taskDateRange(schedules.filter((item) => item.taskId === predecessor.id));
  const taskRange = taskDateRange(schedules.filter((item) => item.taskId === task.id));
  if (!predecessorRange || !taskRange) return null;
  const expectedStart = nextWorkingDate(predecessorRange.end, weekendWork);
  if (taskRange.start >= expectedStart) return null;
  return {
    taskId: task.id,
    predecessorId: predecessor.id,
    predecessorTitle: predecessor.title,
    expectedStart,
    actualStart: taskRange.start,
  };
}

export function dependencyIssues(tasks: Task[], schedules: Schedule[], weekendWork: boolean) {
  const result = new Map<RecordId, DependencyIssue>();
  for (const task of tasks) {
    const issue = dependencyIssue(task, tasks, schedules, weekendWork);
    if (issue) result.set(task.id, issue);
  }
  return result;
}

export interface RollupValue {
  progress: number;
  weight: number;
}

export function rollupProgress(tasks: Task[], schedules: Schedule[], weekendWork: boolean) {
  const children = new Map<RecordId | null, Task[]>();
  for (const task of tasks) {
    const key = task.parentId ?? null;
    children.set(key, [...(children.get(key) ?? []), task]);
  }
  const result = new Map<RecordId, RollupValue>();
  const visiting = new Set<RecordId>();
  const calculate = (task: Task): RollupValue => {
    const cached = result.get(task.id);
    if (cached) return cached;
    if (visiting.has(task.id)) return { progress: task.progress, weight: 1 };
    visiting.add(task.id);
    const directChildren = children.get(task.id) ?? [];
    let value: RollupValue;
    if (directChildren.length) {
      const childValues = directChildren.map(calculate);
      const weight = childValues.reduce((sum, child) => sum + child.weight, 0);
      value = {
        progress: weight
          ? Math.round(childValues.reduce((sum, child) => sum + child.progress * child.weight, 0) / weight)
          : 0,
        weight,
      };
    } else {
      const ownSchedules = schedules.filter((schedule) => schedule.taskId === task.id);
      const scheduledWeight = ownSchedules.reduce(
        (sum, schedule) => sum + workingDaysBetween(schedule.startDate, schedule.endDate, weekendWork),
        0,
      );
      value = { progress: task.progress, weight: Math.max(1, scheduledWeight) };
    }
    visiting.delete(task.id);
    result.set(task.id, value);
    return value;
  };
  tasks.forEach(calculate);
  return result;
}

export function createsDependencyCycle(tasks: Task[], taskId: RecordId, predecessorId: RecordId | null) {
  if (!predecessorId) return false;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visited = new Set<RecordId>([taskId]);
  let current = predecessorId;
  while (current) {
    if (visited.has(current)) return true;
    visited.add(current);
    const next = byId.get(current)?.predecessorId;
    if (!next) return false;
    current = next;
  }
  return false;
}

/** Recompute deterministic WBS codes after a hierarchy change. */
export function renumberTasks(tasks: Task[]) {
  const byParent = new Map<RecordId | null, Task[]>();
  for (const task of tasks) {
    const key = task.parentId ?? null;
    byParent.set(key, [...(byParent.get(key) ?? []), task]);
  }
  byParent.forEach((items) => items.sort(compareTasks));
  const codes = new Map<RecordId, string>();
  const visited = new Set<RecordId>();
  const walk = (parentId: RecordId | null, prefix: string) => {
    (byParent.get(parentId) ?? []).forEach((task, index) => {
      if (visited.has(task.id)) return;
      visited.add(task.id);
      const code = `${prefix}${prefix ? "." : ""}${String(index + 1).padStart(prefix ? 1 : 2, "0")}`;
      codes.set(task.id, code);
      walk(task.id, code);
    });
  };
  walk(null, "");
  return tasks.map((task) => ({ ...task, code: codes.get(task.id) ?? task.code }));
}

export function nextTaskCode(tasks: Task[], parentId: RecordId | null) {
  const parent = parentId ? tasks.find((task) => task.id === parentId) : null;
  const siblings = tasks.filter((task) => task.parentId === parentId);
  return `${parent?.code ? `${parent.code}.` : ""}${String(siblings.length + 1).padStart(parent ? 1 : 2, "0")}`;
}
