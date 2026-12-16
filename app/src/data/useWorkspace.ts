import { useCallback, useEffect, useRef, useState } from "react";
import { descendantIds, renumberTasks } from "@/lib/wbs";
import { createWorkspaceDataSource } from "./runtime";
import type { FieldMapping, SchedulePatch, TaskPatch, WorkspaceDataSource, WorkspaceSnapshot } from "./types";
import type { ScheduleInput, TaskInput } from "@/lib/wbs";

function errorMessage(error: unknown) {
  const raw = error instanceof Error
    ? error.message
    : typeof error === "object" && error && "message" in error
      ? String(error.message)
      : String(error);
  if (/permission|forbidden|403|无权限/i.test(raw)) {
    return `${raw}。请检查 bitable:app 用户身份权限、应用发布状态及当前用户的表格编辑权限。`;
  }
  return raw || "未知错误";
}

export function useWorkspace() {
  const sourceRef = useRef<WorkspaceDataSource | null>(null);
  const snapshotRef = useRef<WorkspaceSnapshot | null>(null);
  const requestRef = useRef(0);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState("");

  const updateSnapshot = useCallback((next: WorkspaceSnapshot | null) => {
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const refresh = useCallback(async (initial = false) => {
    const source = sourceRef.current;
    if (!source) return;
    const request = ++requestRef.current;
    setIsFetching(true);
    if (initial) setIsLoading(true);
    try {
      const next = await source.load();
      if (request === requestRef.current) {
        updateSnapshot(next);
        setError("");
      }
    } catch (cause) {
      if (request === requestRef.current) setError(errorMessage(cause));
    } finally {
      if (request === requestRef.current) {
        setIsFetching(false);
        setIsLoading(false);
      }
    }
  }, [updateSnapshot]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const initialize = async () => {
      setIsLoading(true);
      try {
        const source = await createWorkspaceDataSource();
        if (!active) return;
        sourceRef.current = source;
        unsubscribe = source.subscribe(() => void refresh());
        await refresh(true);
      } catch (cause) {
        if (active) {
          setError(errorMessage(cause));
          setIsLoading(false);
          setIsFetching(false);
        }
      }
    };
    void initialize();
    return () => {
      active = false;
      requestRef.current += 1;
      unsubscribe?.();
    };
  }, [refresh]);

  const run = useCallback(async <T,>(
    action: (source: WorkspaceDataSource) => Promise<T>,
    optimistic?: (current: WorkspaceSnapshot) => WorkspaceSnapshot,
    reload = false,
  ) => {
    const source = sourceRef.current;
    if (!source) throw new Error("数据源尚未就绪");
    const previous = snapshotRef.current;
    if (optimistic && previous) updateSnapshot(optimistic(previous));
    setPending((count) => count + 1);
    try {
      const result = await action(source);
      if (reload) await refresh();
      setError("");
      return result;
    } catch (cause) {
      if (optimistic && previous) updateSnapshot(previous);
      const message = errorMessage(cause);
      setError(message);
      throw new Error(message);
    } finally {
      setPending((count) => Math.max(0, count - 1));
    }
  }, [refresh, updateSnapshot]);

  const createTask = useCallback((values: TaskInput) => {
    const tasks = snapshotRef.current?.tasks ?? [];
    return run((source) => source.createTask(values, tasks), undefined, true);
  }, [run]);

  const updateTask = useCallback((id: string, values: TaskPatch) => {
    const tasks = snapshotRef.current?.tasks ?? [];
    return run(
      (source) => source.updateTask(id, values, tasks),
      (current) => {
        let next = current.tasks.map((task) => task.id === id ? { ...task, ...values } : task);
        if (values.parentId !== undefined) next = renumberTasks(next);
        return { ...current, tasks: next };
      },
    );
  }, [run]);

  const deleteTask = useCallback((id: string) => {
    const tasks = snapshotRef.current?.tasks ?? [];
    const schedules = snapshotRef.current?.schedules ?? [];
    return run(
      (source) => source.deleteTask(id, tasks, schedules),
      (current) => {
        const ids = descendantIds(current.tasks, id);
        return {
          ...current,
          tasks: current.tasks.filter((task) => !ids.has(task.id)),
          schedules: current.schedules.filter((schedule) => !ids.has(schedule.taskId)),
        };
      },
    );
  }, [run]);

  const createSchedule = useCallback((values: ScheduleInput) => {
    const schedules = snapshotRef.current?.schedules ?? [];
    return run((source) => source.createSchedule(values, schedules), undefined, true);
  }, [run]);

  const updateSchedule = useCallback((id: string, values: SchedulePatch) => run(
    (source) => source.updateSchedule(id, values),
    (current) => ({
      ...current,
      schedules: current.schedules.map((schedule) => schedule.id === id ? { ...schedule, ...values } : schedule),
    }),
  ), [run]);

  const deleteSchedule = useCallback((id: string) => run(
    (source) => source.deleteSchedule(id),
    (current) => ({ ...current, schedules: current.schedules.filter((schedule) => schedule.id !== id) }),
  ), [run]);

  const saveMapping = useCallback((mapping: FieldMapping) => run(
    (source) => source.saveMapping(mapping),
    undefined,
    true,
  ), [run]);

  const resetDemo = useCallback(() => run(async (source) => {
    if (!source.resetDemo) throw new Error("仅浏览器演示支持恢复示例数据");
    await source.resetDemo();
  }, undefined, true), [run]);

  return {
    workspace: snapshot,
    isLoading,
    isFetching,
    pending,
    error,
    refresh,
    createTask,
    updateTask,
    deleteTask,
    createSchedule,
    updateSchedule,
    deleteSchedule,
    saveMapping,
    resetDemo,
  };
}
