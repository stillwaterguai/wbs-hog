import { emptyMapping, SCHEDULE_FIELD_KEYS, TASK_FIELD_KEYS, type FieldMapping, type ScheduleFieldKey, type TableMeta, type TaskFieldKey } from "./types";

export const FIELD_TYPES = {
  text: [1],
  number: [2],
  select: [1, 3],
  date: [5],
  checkbox: [7],
  link: [18, 21],
} as const;

export const TASK_FIELD_RULES: Record<TaskFieldKey, { label: string; required: boolean; types: readonly number[]; aliases: string[] }> = {
  code: { label: "WBS 编码", required: false, types: FIELD_TYPES.text, aliases: ["WBS编码", "WBS 编码", "WBS", "编码"] },
  title: { label: "任务名称", required: true, types: FIELD_TYPES.text, aliases: ["任务名称", "任务", "名称", "标题"] },
  parentId: { label: "上级任务", required: true, types: FIELD_TYPES.link, aliases: ["上级任务", "父任务", "上级", "父级"] },
  predecessorId: { label: "前置任务", required: false, types: FIELD_TYPES.link, aliases: ["前置任务", "前置", "依赖任务"] },
  owner: { label: "负责人", required: false, types: FIELD_TYPES.text, aliases: ["负责人", " Owner ", "Owner"] },
  status: { label: "状态", required: false, types: FIELD_TYPES.select, aliases: ["状态", "任务状态"] },
  progress: { label: "进度（0–100）", required: false, types: FIELD_TYPES.number, aliases: ["进度", "完成进度", "完成度"] },
  deliverable: { label: "交付物", required: false, types: FIELD_TYPES.text, aliases: ["交付物", "交付成果"] },
  acceptance: { label: "验收标准", required: false, types: FIELD_TYPES.text, aliases: ["验收标准", "验收条件"] },
  expanded: { label: "展开状态", required: false, types: FIELD_TYPES.checkbox, aliases: ["展开状态", "展开", "是否展开"] },
  sortOrder: { label: "排序", required: false, types: FIELD_TYPES.number, aliases: ["排序", "顺序", " sortOrder "] },
};

export const SCHEDULE_FIELD_RULES: Record<ScheduleFieldKey, { label: string; required: boolean; types: readonly number[]; aliases: string[] }> = {
  taskId: { label: "所属任务（关联）", required: true, types: FIELD_TYPES.link, aliases: ["所属任务", "任务", "关联任务"] },
  title: { label: "日程名称", required: true, types: FIELD_TYPES.text, aliases: ["日程名称", "名称", "标题", "日程"] },
  startDate: { label: "开始日期", required: true, types: FIELD_TYPES.date, aliases: ["开始日期", "开始时间", "开始"] },
  endDate: { label: "结束日期", required: true, types: FIELD_TYPES.date, aliases: ["结束日期", "结束时间", "完成日期", "结束"] },
  kind: { label: "日程类型", required: false, types: FIELD_TYPES.select, aliases: ["日程类型", "类型"] },
  color: { label: "颜色", required: false, types: FIELD_TYPES.select, aliases: ["颜色", "标记颜色"] },
  notes: { label: "备注", required: false, types: FIELD_TYPES.text, aliases: ["备注", "说明"] },
  sortOrder: { label: "排序", required: false, types: FIELD_TYPES.number, aliases: ["排序", "顺序"] },
};

function normalized(value: string) {
  return value.trim().toLowerCase().replace(/[\s_\-（）()]/g, "");
}

function findField(table: TableMeta | undefined, aliases: string[], currentId?: string) {
  if (!table) return "";
  if (currentId && table.fields.some((field) => field.id === currentId)) return currentId;
  for (const alias of aliases) {
    const exact = table.fields.find((field) => normalized(field.name) === normalized(alias));
    if (exact) return exact.id;
  }
  for (const alias of aliases) {
    const partial = table.fields.find((field) => normalized(field.name).includes(normalized(alias)));
    if (partial) return partial.id;
  }
  return "";
}

export function suggestMapping(
  catalog: TableMeta[],
  taskTableId: string,
  scheduleTableId: string,
  current?: FieldMapping,
): FieldMapping {
  const mapping = emptyMapping();
  mapping.taskTableId = taskTableId;
  mapping.scheduleTableId = scheduleTableId;
  const taskTable = catalog.find((table) => table.id === taskTableId);
  const scheduleTable = catalog.find((table) => table.id === scheduleTableId);
  for (const key of TASK_FIELD_KEYS) {
    mapping.task[key] = findField(taskTable, TASK_FIELD_RULES[key].aliases, current?.taskTableId === taskTableId ? current.task[key] : "");
  }
  for (const key of SCHEDULE_FIELD_KEYS) {
    mapping.schedule[key] = findField(scheduleTable, SCHEDULE_FIELD_RULES[key].aliases, current?.scheduleTableId === scheduleTableId ? current.schedule[key] : "");
  }
  return mapping;
}

export function initialMapping(catalog: TableMeta[], activeTableId?: string | null, saved?: FieldMapping | null) {
  if (saved && catalog.some((table) => table.id === saved.taskTableId)) return saved;
  const active = catalog.find((table) => table.id === activeTableId);
  const namedTasks = catalog.find((table) => /任务|task|wbs/i.test(table.name) && !/日程|schedule/i.test(table.name));
  const taskTable = namedTasks ?? active ?? catalog[0];
  const namedSchedules = catalog.find((table) => /日程|schedule/i.test(table.name) && table.id !== taskTable?.id);
  const scheduleTable = namedSchedules ?? catalog.find((table) => table.id !== taskTable?.id);
  return suggestMapping(catalog, taskTable?.id ?? "", scheduleTable?.id ?? "");
}

export function validateMapping(mapping: FieldMapping, catalog: TableMeta[]) {
  const issues: string[] = [];
  const taskTable = catalog.find((table) => table.id === mapping.taskTableId);
  const scheduleTable = catalog.find((table) => table.id === mapping.scheduleTableId);
  if (!taskTable) issues.push("请选择任务数据表");
  if (!scheduleTable) issues.push("请选择日程数据表");
  if (taskTable && scheduleTable && taskTable.id === scheduleTable.id) issues.push("任务表与日程表必须是两张不同的数据表");
  for (const key of TASK_FIELD_KEYS) {
    const rule = TASK_FIELD_RULES[key];
    const id = mapping.task[key];
    if (rule.required && !id) issues.push(`任务表未映射“${rule.label}”`);
    if (id && taskTable && !taskTable.fields.some((field) => field.id === id && rule.types.includes(field.type))) {
      issues.push(`任务表“${rule.label}”字段类型不匹配`);
    }
  }
  for (const key of SCHEDULE_FIELD_KEYS) {
    const rule = SCHEDULE_FIELD_RULES[key];
    const id = mapping.schedule[key];
    if (rule.required && !id) issues.push(`日程表未映射“${rule.label}”`);
    if (id && scheduleTable && !scheduleTable.fields.some((field) => field.id === id && rule.types.includes(field.type))) {
      issues.push(`日程表“${rule.label}”字段类型不匹配`);
    }
  }
  return issues;
}
