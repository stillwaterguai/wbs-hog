import type { IFieldMeta, IOpenCellValue, IRecord, ITable } from "@lark-base-open/js-sdk";
import { toISODate } from "@/lib/date";
import {
  COLOR_LABELS,
  KIND_LABELS,
  STATUS_LABELS,
  descendantIds,
  nextTaskCode,
  renumberTasks,
  type RecordId,
  type Schedule,
  type ScheduleColor,
  type ScheduleInput,
  type ScheduleKind,
  type Task,
  type TaskInput,
  type TaskStatus,
} from "@/lib/wbs";
import { initialMapping, suggestMapping, validateMapping } from "./mapping";
import type { FieldMapping, TableMeta, TaskFieldKey, ScheduleFieldKey, WorkspaceDataSource, WorkspaceSnapshot } from "./types";

const MAPPING_PREFIX = "xu-wbs-feishu-mapping-v1:";
const HANDSHAKE_TIMEOUT = 8000;
type Fields = Record<string, IOpenCellValue>;

/** SDK 与宿主通过 postMessage 握手；不在多维表格中打开时不会报错也不会返回，用超时兜底。 */
function withTimeout<T>(task: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** 不同版本 SDK 的 addRecord 返回类型略有差异，统一取出记录 ID。 */
function recordIdOf(result: unknown): string {
  if (typeof result === "string") return result;
  if (result && typeof result === "object" && "recordId" in result) return String(result.recordId);
  throw new Error("新建记录后未取到记录 ID");
}

function textValue(value: IOpenCellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => textValue(item as IOpenCellValue)).filter(Boolean).join("、");
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("name" in value && typeof value.name === "string") return value.name;
    if ("value" in value) return textValue(value.value as IOpenCellValue);
  }
  return "";
}

function linkValue(value: IOpenCellValue | undefined): RecordId | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const id = linkValue(item as IOpenCellValue);
      if (id) return id;
    }
    return null;
  }
  if (typeof value === "object") {
    if ("recordIds" in value && Array.isArray(value.recordIds)) return value.recordIds[0] ?? null;
    if ("record_ids" in value && Array.isArray(value.record_ids)) return value.record_ids[0] ?? null;
  }
  return null;
}

function numberValue(value: IOpenCellValue | undefined, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number(textValue(value));
  return Number.isFinite(parsed) && textValue(value) !== "" ? parsed : fallback;
}

function booleanValue(value: IOpenCellValue | undefined) {
  if (typeof value === "boolean") return value;
  const text = textValue(value).toLowerCase();
  return text === "true" || text === "是" || text === "1";
}

function dateValue(value: IOpenCellValue | undefined) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : toISODate(date);
  }
  if (Array.isArray(value)) return dateValue(value[0] as IOpenCellValue);
  const match = textValue(value).match(/\d{4}-\d{2}-\d{2}/);
  return match?.[0] ?? "";
}

function statusValue(value: string): TaskStatus {
  const normalized = value.trim().toLowerCase();
  if (normalized in STATUS_LABELS) return normalized as TaskStatus;
  if (/未开始|待办|todo/.test(normalized)) return "todo";
  if (/风险|阻塞|risk/.test(normalized)) return "risk";
  if (/完成|done/.test(normalized)) return "done";
  if (/进行|active|progress/.test(normalized)) return "active";
  return "todo";
}

function kindValue(value: string): ScheduleKind {
  const normalized = value.trim().toLowerCase();
  if (normalized in KIND_LABELS) return normalized as ScheduleKind;
  if (/里程碑|milestone/.test(normalized)) return "milestone";
  if (/实际|actual/.test(normalized)) return "actual";
  return "planned";
}

function colorValue(value: string): ScheduleColor {
  const normalized = value.trim().toLowerCase();
  if (["lime", "charcoal", "sage", "terracotta", "blue"].includes(normalized)) return normalized as ScheduleColor;
  const entry = Object.entries(COLOR_LABELS).find(([, label]) => label === value.trim());
  return (entry?.[0] as ScheduleColor | undefined) ?? "lime";
}

function readSavedMapping(key: string) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as FieldMapping : null;
  } catch {
    return null;
  }
}

async function allRecords(table: ITable) {
  const records: IRecord[] = [];
  let pageToken: number | undefined;
  const seen = new Set<number>();
  do {
    const response = await table.getRecordsByPage({ pageSize: 200, pageToken });
    records.push(...response.records);
    pageToken = response.hasMore ? response.pageToken : undefined;
    if (pageToken !== undefined && seen.has(pageToken)) {
      throw new Error(`数据表 ${table.id} 分页标记重复，读取已停止`);
    }
    if (pageToken !== undefined) seen.add(pageToken);
  } while (pageToken !== undefined);
  return records;
}

function chunks<T>(items: T[], size = 200) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

function fieldOptions(meta: IFieldMeta) {
  if (!("property" in meta) || !meta.property || typeof meta.property !== "object" || !("options" in meta.property)) return undefined;
  const options = meta.property.options;
  if (!Array.isArray(options)) return undefined;
  return options.flatMap((option) => {
    if (!option || typeof option !== "object" || !("id" in option) || !("name" in option)) return [];
    return [{ id: String(option.id), name: String(option.name) }];
  });
}

export async function createFeishuDataSource(): Promise<WorkspaceDataSource> {
  // 自定义插件（服务地址）在前端通过官方 SDK 与多维表格主端通信，按当前登录用户身份读写当前 Base。
  const sdk = await import("@lark-base-open/js-sdk");
  const selection = await withTimeout(
    sdk.bitable.base.getSelection(),
    HANDSHAKE_TIMEOUT,
    "无法连接飞书多维表格：请从多维表格右上角「多维表格插件 → 自定义插件」中打开本页面；浏览器直接访问请使用演示模式。",
  );
  const tableMetas = await sdk.bitable.base.getTableMetaList();
  const catalog: TableMeta[] = await Promise.all(tableMetas.map(async (meta) => {
    const table = await sdk.bitable.base.getTableById(meta.id);
    const fields = await table.getFieldMetaList();
    return {
      id: meta.id,
      name: meta.name,
      fields: fields.map((field) => ({
        id: field.id,
        name: field.name,
        type: field.type,
        isPrimary: field.isPrimary,
        options: fieldOptions(field),
      })),
    };
  }));
  const storageKey = `${MAPPING_PREFIX}${selection.baseId ?? "current-base"}`;
  let mapping = initialMapping(catalog, selection.tableId, readSavedMapping(storageKey));

  const taskTableMeta = () => catalog.find((table) => table.id === mapping.taskTableId);
  const scheduleTableMeta = () => catalog.find((table) => table.id === mapping.scheduleTableId);
  const getTaskTable = () => sdk.bitable.base.getTableById(mapping.taskTableId);
  const getScheduleTable = () => sdk.bitable.base.getTableById(mapping.scheduleTableId);

  const textCell = (value: string | null): IOpenCellValue => value === null
    ? null
    : [{ type: sdk.IOpenSegmentType.Text, text: value }];

  const selectCell = (table: TableMeta | undefined, fieldId: string, label: string): IOpenCellValue => {
    const field = table?.fields.find((item) => item.id === fieldId);
    if (!field) return null;
    if (field.type === sdk.FieldType.Text) return textCell(label);
    const option = field.options?.find((item) => item.name === label || item.id === label);
    if (!option) throw new Error(`单选字段“${field.name}”缺少选项“${label}”，请先在多维表格中添加该选项`);
    return { id: option.id, text: option.name };
  };

  const linkCell = (recordId: string | null): IOpenCellValue => recordId === null ? null : {
    text: "",
    type: "text",
    recordIds: [recordId],
    tableId: mapping.taskTableId,
    record_ids: [recordId],
    table_id: mapping.taskTableId,
  };

  const dateCell = (value: string) => new Date(`${value}T00:00:00`).getTime();

  const taskFieldValue = (key: TaskFieldKey, value: unknown): IOpenCellValue => {
    switch (key) {
      case "parentId":
      case "predecessorId": return linkCell(value as string | null);
      case "progress":
      case "sortOrder": return Number(value ?? 0);
      case "expanded": return Boolean(value);
      case "status": return selectCell(taskTableMeta(), mapping.task[key], STATUS_LABELS[value as TaskStatus]);
      case "title":
      case "code":
      case "owner":
      case "deliverable":
      case "acceptance": return textCell(value as string | null);
    }
  };

  const scheduleFieldValue = (key: ScheduleFieldKey, value: unknown): IOpenCellValue => {
    switch (key) {
      case "taskId": return linkCell(value as string);
      case "startDate":
      case "endDate": return dateCell(String(value));
      case "kind": return selectCell(scheduleTableMeta(), mapping.schedule[key], KIND_LABELS[value as ScheduleKind]);
      case "color": return selectCell(scheduleTableMeta(), mapping.schedule[key], COLOR_LABELS[value as ScheduleColor]);
      case "title":
      case "notes": return textCell(value as string | null);
      case "sortOrder": return Number(value ?? 0);
    }
  };

  const taskPatchFields = (values: Partial<TaskInput> & { expanded?: boolean; code?: string; sortOrder?: number }) => {
    const fields: Fields = {};
    for (const key of Object.keys(values) as TaskFieldKey[]) {
      const fieldId = mapping.task[key];
      if (fieldId) fields[fieldId] = taskFieldValue(key, values[key]);
    }
    return fields;
  };

  const schedulePatchFields = (values: Partial<ScheduleInput> & { sortOrder?: number }) => {
    const fields: Fields = {};
    for (const key of Object.keys(values) as ScheduleFieldKey[]) {
      const fieldId = mapping.schedule[key];
      if (fieldId) fields[fieldId] = scheduleFieldValue(key, values[key]);
    }
    return fields;
  };

  const readTasks = (records: IRecord[]) => {
    const tasks = records.map((record, index): Task => ({
      id: record.recordId,
      parentId: linkValue(record.fields[mapping.task.parentId]),
      predecessorId: mapping.task.predecessorId ? linkValue(record.fields[mapping.task.predecessorId]) : null,
      code: mapping.task.code ? textValue(record.fields[mapping.task.code]) : "",
      title: textValue(record.fields[mapping.task.title]) || "未命名任务",
      owner: mapping.task.owner ? textValue(record.fields[mapping.task.owner]) || "未分配" : "未分配",
      status: mapping.task.status ? statusValue(textValue(record.fields[mapping.task.status])) : "todo",
      progress: mapping.task.progress ? Math.min(100, Math.max(0, numberValue(record.fields[mapping.task.progress]))) : 0,
      deliverable: mapping.task.deliverable ? textValue(record.fields[mapping.task.deliverable]) || null : null,
      acceptance: mapping.task.acceptance ? textValue(record.fields[mapping.task.acceptance]) || null : null,
      expanded: mapping.task.expanded ? booleanValue(record.fields[mapping.task.expanded]) : true,
      sortOrder: mapping.task.sortOrder ? numberValue(record.fields[mapping.task.sortOrder], index) : index,
    }));
    return !mapping.task.code || tasks.some((task) => !task.code) ? renumberTasks(tasks) : tasks;
  };

  const readSchedules = (records: IRecord[]) => records.map((record, index): Schedule | null => {
    const taskId = linkValue(record.fields[mapping.schedule.taskId]);
    const startDate = dateValue(record.fields[mapping.schedule.startDate]);
    const endDate = dateValue(record.fields[mapping.schedule.endDate]);
    if (!taskId || !startDate || !endDate) return null;
    const kind = mapping.schedule.kind ? kindValue(textValue(record.fields[mapping.schedule.kind])) : "planned";
    return {
      id: record.recordId,
      taskId,
      title: textValue(record.fields[mapping.schedule.title]) || "未命名日程",
      startDate,
      endDate: kind === "milestone" ? startDate : endDate < startDate ? startDate : endDate,
      kind,
      color: mapping.schedule.color ? colorValue(textValue(record.fields[mapping.schedule.color])) : "lime",
      notes: mapping.schedule.notes ? textValue(record.fields[mapping.schedule.notes]) || null : null,
      sortOrder: mapping.schedule.sortOrder ? numberValue(record.fields[mapping.schedule.sortOrder], index) : index,
    };
  }).filter((schedule): schedule is Schedule => Boolean(schedule));

  const load = async (): Promise<WorkspaceSnapshot> => {
    const configurationIssues = validateMapping(mapping, catalog);
    const taskName = taskTableMeta()?.name ?? "飞书 WBS";
    if (configurationIssues.length) {
      return {
        mode: "feishu",
        projectName: taskName,
        sourceLabel: "飞书多维表格 · 待配置",
        tasks: [],
        schedules: [],
        catalog,
        mapping,
        needsConfiguration: true,
        configurationIssues,
      };
    }
    const [taskTable, scheduleTable] = await Promise.all([getTaskTable(), getScheduleTable()]);
    const [taskRecords, scheduleRecords] = await Promise.all([allRecords(taskTable), allRecords(scheduleTable)]);
    return {
      mode: "feishu",
      projectName: taskName,
      sourceLabel: `飞书多维表格 · ${taskName}＋${scheduleTableMeta()!.name}`,
      tasks: readTasks(taskRecords),
      schedules: readSchedules(scheduleRecords),
      catalog,
      mapping,
      needsConfiguration: false,
      configurationIssues: [],
    };
  };

  return {
    mode: "feishu",
    load,
    async saveMapping(next) {
      const issues = validateMapping(next, catalog);
      if (issues.length) throw new Error(issues.join("；"));
      mapping = suggestMapping(catalog, next.taskTableId, next.scheduleTableId, next);
      window.localStorage.setItem(storageKey, JSON.stringify(mapping));
    },
    async createTask(values, tasks) {
      const draft: Task = {
        ...values,
        id: "pending",
        code: nextTaskCode(tasks, values.parentId),
        sortOrder: Math.max(-1, ...tasks.map((task) => task.sortOrder)) + 1,
        expanded: true,
      };
      const table = await getTaskTable();
      const created = await table.addRecord({ fields: taskPatchFields(draft) });
      return { ...draft, id: recordIdOf(created) };
    },
    async updateTask(id, values, tasks) {
      let next = tasks.map((task) => task.id === id ? { ...task, ...values } : task);
      if (values.parentId !== undefined) next = renumberTasks(next);
      const previousById = new Map(tasks.map((task) => [task.id, task]));
      const changed = next.filter((task) => {
        const previous = previousById.get(task.id);
        return task.id === id || previous?.code !== task.code;
      });
      const records: IRecord[] = changed.map((task) => ({
        recordId: task.id,
        fields: task.id === id
          ? { ...taskPatchFields(values), ...(mapping.task.code ? { [mapping.task.code]: textCell(task.code) } : {}) }
          : mapping.task.code ? { [mapping.task.code]: textCell(task.code) } : {},
      })).filter((record) => Object.keys(record.fields).length);
      if (!records.length) return;
      const table = await getTaskTable();
      for (const batch of chunks(records)) await table.setRecords(batch);
    },
    async deleteTask(id, tasks, schedules) {
      const ids = descendantIds(tasks, id);
      const scheduleIds = schedules.filter((schedule) => ids.has(schedule.taskId)).map((schedule) => schedule.id);
      const [taskTable, scheduleTable] = await Promise.all([getTaskTable(), getScheduleTable()]);
      for (const batch of chunks(scheduleIds)) await scheduleTable.deleteRecords(batch);
      for (const batch of chunks([...ids])) await taskTable.deleteRecords(batch);
      return ids.size;
    },
    async createSchedule(values, schedules) {
      const sortOrder = Math.max(-1, ...schedules.map((schedule) => schedule.sortOrder)) + 1;
      const table = await getScheduleTable();
      const created = await table.addRecord({ fields: schedulePatchFields({ ...values, sortOrder }) });
      return { ...values, id: recordIdOf(created), sortOrder };
    },
    async updateSchedule(id, values) {
      const fields = schedulePatchFields(values);
      if (!Object.keys(fields).length) return;
      const table = await getScheduleTable();
      await table.setRecord(id, { fields });
    },
    async deleteSchedule(id) {
      const table = await getScheduleTable();
      await table.deleteRecord(id);
    },
    subscribe(listener) {
      let disposed = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanups: (() => void)[] = [];
      const notify = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(listener, 220);
      };
      const setup = async () => {
        if (validateMapping(mapping, catalog).length) return;
        const tables = await Promise.all([getTaskTable(), getScheduleTable()]);
        for (const table of tables) {
          await table.registerTableEvent(sdk.WidgetTableEvent.RecordAdd);
          await table.registerTableEvent(sdk.WidgetTableEvent.RecordModify);
          await table.registerTableEvent(sdk.WidgetTableEvent.RecordDelete);
          if (disposed) return;
          cleanups.push(table.onRecordAdd(notify), table.onRecordModify(notify), table.onRecordDelete(notify));
        }
      };
      void setup().catch(() => {
        // Manual refresh remains available if the host does not forward events.
      });
      return () => {
        disposed = true;
        if (timer) clearTimeout(timer);
        cleanups.forEach((cleanup) => cleanup());
      };
    },
  };
}
