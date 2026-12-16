import { asc, eq, inArray } from "drizzle-orm";
import { schedules, tasks } from "@db/schema";
import { getDb } from "./connection";

export async function getWorkspace() {
  const db = getDb();
  const [taskRows, scheduleRows] = await Promise.all([
    db.select().from(tasks).orderBy(asc(tasks.sortOrder), asc(tasks.id)),
    db.select().from(schedules).orderBy(asc(schedules.startDate), asc(schedules.id)),
  ]);
  return { tasks: taskRows, schedules: scheduleRows };
}

export async function nextTaskIdentity(parentId?: number | null) {
  const allTasks = await getDb().select().from(tasks);
  const siblings = allTasks.filter((task) => task.parentId === (parentId ?? null));
  const parent = parentId ? allTasks.find((task) => task.id === parentId) : undefined;
  if (parentId && !parent) throw new Error("上级任务不存在");
  const nextIndex = siblings.reduce((max, task) => {
    const suffix = Number(task.code.split(".").at(-1));
    return Number.isFinite(suffix) ? Math.max(max, suffix) : max;
  }, 0) + 1;
  const code = parent
    ? `${parent.code}.${nextIndex}`
    : String(nextIndex).padStart(2, "0");
  const sortOrder = siblings.reduce((max, task) => Math.max(max, task.sortOrder), 0) + 1;
  return { code, sortOrder };
}

export async function moveTask(taskId: number, parentId: number | null) {
  const db = getDb();
  const allTasks = await db.select().from(tasks);
  const current = allTasks.find((task) => task.id === taskId);
  if (!current) throw new Error("任务不存在");
  if (parentId === taskId) throw new Error("任务不能成为自己的上级");
  const parent = parentId ? allTasks.find((task) => task.id === parentId) : null;
  if (parentId && !parent) throw new Error("上级任务不存在");

  const descendants = new Set<number>([taskId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of allTasks) {
      if (task.parentId && descendants.has(task.parentId) && !descendants.has(task.id)) {
        descendants.add(task.id);
        changed = true;
      }
    }
  }
  if (parentId && descendants.has(parentId)) {
    throw new Error("不能将任务移动到自己的下级任务中");
  }

  const siblings = allTasks.filter(
    (task) => task.id !== taskId && task.parentId === parentId,
  );
  const nextIndex = siblings.reduce((max, task) => {
    const suffix = Number(task.code.split(".").at(-1));
    return Number.isFinite(suffix) ? Math.max(max, suffix) : max;
  }, 0) + 1;
  const code = parent
    ? `${parent.code}.${nextIndex}`
    : String(nextIndex).padStart(2, "0");
  const sortOrder = siblings.reduce((max, task) => Math.max(max, task.sortOrder), 0) + 1;
  const subtree = allTasks
    .filter((task) => descendants.has(task.id) && task.id !== taskId)
    .sort((a, b) => a.code.split(".").length - b.code.split(".").length);

  await db.transaction(async (tx) => {
    await tx.update(tasks).set({
      parentId,
      code,
      sortOrder,
      updatedAt: new Date(),
    }).where(eq(tasks.id, taskId));
    for (const task of subtree) {
      await tx.update(tasks).set({
        code: `${code}${task.code.slice(current.code.length)}`,
        updatedAt: new Date(),
      }).where(eq(tasks.id, task.id));
    }
  });
  return { id: taskId, parentId, code };
}

export async function validateTaskDefinition(
  taskId: number | null,
  predecessorId: number | null,
) {
  if (!predecessorId) return;
  const allTasks = await getDb().select().from(tasks);
  const byId = new Map(allTasks.map((task) => [task.id, task]));
  if (taskId && predecessorId === taskId) throw new Error("前置任务不能是自己");
  const current = taskId ? byId.get(taskId) : null;
  if (current && allTasks.some((task) => task.parentId === current.id)) {
    throw new Error("父任务进度和日期由下级汇总，请仅在工作包上设置前置依赖");
  }
  const predecessor = byId.get(predecessorId);
  if (!predecessor) throw new Error("前置任务不存在");
  if (allTasks.some((task) => task.parentId === predecessor.id)) {
    throw new Error("请选择没有下级的执行任务作为前置任务");
  }
  const visited = new Set<number>(taskId ? [taskId] : []);
  let cursor: number | null = predecessorId;
  while (cursor) {
    if (visited.has(cursor)) throw new Error("前置依赖不能形成循环");
    visited.add(cursor);
    cursor = byId.get(cursor)?.predecessorId ?? null;
  }
}

export async function deleteTaskTree(taskId: number) {
  const db = getDb();
  const allTasks = await db.select().from(tasks);
  const ids = new Set<number>([taskId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of allTasks) {
      if (task.parentId && ids.has(task.parentId) && !ids.has(task.id)) {
        ids.add(task.id);
        changed = true;
      }
    }
  }
  const taskIds = [...ids];
  await db.transaction(async (tx) => {
    await tx.update(tasks).set({ predecessorId: null }).where(inArray(tasks.predecessorId, taskIds));
    await tx.delete(schedules).where(inArray(schedules.taskId, taskIds));
    await tx.delete(tasks).where(inArray(tasks.id, taskIds));
  });
  return { deleted: taskIds.length };
}

export async function removeSchedule(scheduleId: number) {
  await getDb().delete(schedules).where(eq(schedules.id, scheduleId));
  return { id: scheduleId };
}
