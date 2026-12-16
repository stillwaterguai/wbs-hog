import { descendantIds, nextTaskCode, renumberTasks, type Schedule, type ScheduleInput, type Task, type TaskInput } from "@/lib/wbs";
import { emptyMapping, type FieldMapping, type TableMeta, type WorkspaceDataSource, type WorkspaceSnapshot } from "./types";

const STORAGE_KEY = "xu-wbs-demo-workspace-v1";

const taskSeed = [
  ["01", "产品与体验定义", "林炜", "active", 68],
  ["01.1", "用户研究", "许言", "done", 100],
  ["01.2", "信息架构", "林炜", "active", 75],
  ["01.3", "原型与可用性测试", "许言", "active", 45],
  ["02", "视觉与交互设计", "陈默", "active", 42],
  ["02.1", "设计系统", "陈默", "active", 70],
  ["02.2", "核心页面设计", "周序", "active", 48],
  ["02.3", "动效与响应式适配", "周序", "risk", 20],
  ["03", "工程与交付", "赵启", "active", 18],
  ["03.1", "Web 应用开发", "赵启", "active", 32],
  ["03.2", "数据与接口联调", "唐可", "todo", 12],
  ["03.3", "测试与发布", "唐可", "todo", 0],
] as const;

const scheduleSeed = [
  ["用户研究", "利益相关者访谈", "2026-10-08", "2026-10-16", "actual", "charcoal"],
  ["用户研究", "研究洞察整理", "2026-10-15", "2026-10-23", "planned", "sage"],
  ["信息架构", "内容盘点", "2026-10-19", "2026-10-30", "actual", "charcoal"],
  ["信息架构", "站点地图与任务流", "2026-11-02", "2026-11-13", "planned", "lime"],
  ["原型与可用性测试", "低保真原型", "2026-11-09", "2026-11-25", "actual", "charcoal"],
  ["原型与可用性测试", "第一轮可用性测试", "2026-12-07", "2026-12-18", "planned", "terracotta"],
  ["原型与可用性测试", "测试复盘", "2026-12-21", "2026-12-21", "milestone", "blue"],
  ["设计系统", "基础样式与组件", "2026-11-16", "2026-12-11", "actual", "charcoal"],
  ["设计系统", "组件状态走查", "2026-12-14", "2026-12-25", "planned", "lime"],
  ["核心页面设计", "首页与关键路径", "2026-11-30", "2026-12-30", "planned", "sage"],
  ["核心页面设计", "设计评审", "2027-01-06", "2027-01-06", "milestone", "blue"],
  ["动效与响应式适配", "移动端适配", "2026-12-21", "2027-01-15", "planned", "terracotta"],
  ["动效与响应式适配", "交互动效", "2027-01-04", "2027-01-22", "planned", "sage"],
  ["Web 应用开发", "前端基础与任务树", "2026-12-01", "2026-12-31", "actual", "charcoal"],
  ["Web 应用开发", "时间轴交互", "2026-12-14", "2027-01-20", "planned", "lime"],
  ["数据与接口联调", "数据模型与接口", "2026-12-14", "2027-01-08", "planned", "blue"],
  ["数据与接口联调", "联调与异常处理", "2027-01-11", "2027-01-29", "planned", "sage"],
  ["测试与发布", "全端回归测试", "2027-01-25", "2027-02-05", "planned", "terracotta"],
  ["测试与发布", "正式发布", "2027-02-08", "2027-02-08", "milestone", "charcoal"],
] as const;

const dictionary = new Map([
  ["用户研究", ["用户研究报告与关键体验原则", "完成目标用户访谈，核心洞察经产品与业务负责人确认"]],
  ["信息架构", ["站点地图、任务流与内容清单", "核心任务路径完整，无孤立页面，通过产品与设计评审"]],
  ["核心页面设计", ["核心页面高保真设计稿与可交互原型", "覆盖约定页面和关键状态，通过产品、设计、开发三方评审"]],
  ["设计系统", ["基础组件库与使用规范", "核心组件状态齐全，命名一致，可直接用于页面开发与验收"]],
  ["Web 应用开发", ["可运行的 Web 应用与发布构建", "核心流程可用，生产构建通过，无阻断级缺陷"]],
  ["测试与发布", ["回归报告与正式发布版本", "核心用例全部通过，阻断级缺陷清零，发布检查单签署完成"]],
]);

function seedWorkspace(): { tasks: Task[]; schedules: Schedule[] } {
  const ids = new Map<string, string>();
  const titleToId = new Map<string, string>();
  const tasks: Task[] = taskSeed.map(([code, title, owner, status, progress], index) => {
    const id = `demo-task-${String(index + 1).padStart(2, "0")}`;
    ids.set(code, id);
    titleToId.set(title, id);
    const parentCode = code.includes(".") ? code.split(".")[0] : null;
    return {
      id,
      parentId: parentCode ? ids.get(parentCode) ?? null : null,
      predecessorId: null,
      code,
      title,
      owner,
      status,
      progress,
      deliverable: dictionary.get(title)?.[0] ?? null,
      acceptance: dictionary.get(title)?.[1] ?? null,
      sortOrder: index,
      expanded: true,
    };
  });
  tasks.find((task) => task.title === "核心页面设计")!.predecessorId = titleToId.get("信息架构")!;
  tasks.find((task) => task.title === "测试与发布")!.predecessorId = titleToId.get("Web 应用开发")!;
  const schedules: Schedule[] = scheduleSeed.map(([taskTitle, title, startDate, endDate, kind, color], index) => ({
    id: `demo-schedule-${String(index + 1).padStart(3, "0")}`,
    taskId: titleToId.get(taskTitle)!,
    title,
    startDate,
    endDate,
    kind,
    color,
    notes: null,
    sortOrder: index,
  }));
  return { tasks, schedules };
}

function demoCatalog(): TableMeta[] {
  const text = (id: string, name: string, isPrimary = false) => ({ id, name, type: 1, isPrimary });
  return [
    {
      id: "demo-tasks",
      name: "WBS 任务",
      fields: [
        text("task-title", "任务名称", true), text("task-code", "WBS 编码"),
        { id: "task-parent", name: "上级任务", type: 18, isPrimary: false },
        { id: "task-predecessor", name: "前置任务", type: 18, isPrimary: false },
        text("task-owner", "负责人"), { id: "task-status", name: "状态", type: 3, isPrimary: false },
        { id: "task-progress", name: "进度", type: 2, isPrimary: false },
        text("task-deliverable", "交付物"), text("task-acceptance", "验收标准"),
        { id: "task-expanded", name: "展开", type: 7, isPrimary: false },
        { id: "task-sort", name: "排序", type: 2, isPrimary: false },
      ],
    },
    {
      id: "demo-schedules",
      name: "日程",
      fields: [
        text("schedule-title", "日程名称", true),
        { id: "schedule-task", name: "所属任务", type: 18, isPrimary: false },
        { id: "schedule-start", name: "开始日期", type: 5, isPrimary: false },
        { id: "schedule-end", name: "结束日期", type: 5, isPrimary: false },
        { id: "schedule-kind", name: "类型", type: 3, isPrimary: false },
        { id: "schedule-color", name: "颜色", type: 3, isPrimary: false },
        text("schedule-notes", "备注"), { id: "schedule-sort", name: "排序", type: 2, isPrimary: false },
      ],
    },
  ];
}

export function demoMapping(): FieldMapping {
  const mapping = emptyMapping();
  mapping.taskTableId = "demo-tasks";
  mapping.scheduleTableId = "demo-schedules";
  mapping.task = {
    code: "task-code", title: "task-title", parentId: "task-parent", predecessorId: "task-predecessor",
    owner: "task-owner", status: "task-status", progress: "task-progress", deliverable: "task-deliverable",
    acceptance: "task-acceptance", expanded: "task-expanded", sortOrder: "task-sort",
  };
  mapping.schedule = {
    taskId: "schedule-task", title: "schedule-title", startDate: "schedule-start", endDate: "schedule-end",
    kind: "schedule-kind", color: "schedule-color", notes: "schedule-notes", sortOrder: "schedule-sort",
  };
  return mapping;
}

function readStored() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedWorkspace();
    const parsed = JSON.parse(raw) as { tasks?: Task[]; schedules?: Schedule[] };
    if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.schedules)) return seedWorkspace();
    return { tasks: parsed.tasks, schedules: parsed.schedules };
  } catch {
    return seedWorkspace();
  }
}

function newId(prefix: string) {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${value}`;
}

export function createDemoDataSource(): WorkspaceDataSource {
  let state = readStored();
  const persist = () => window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (!window.localStorage.getItem(STORAGE_KEY)) persist();

  const snapshot = (): WorkspaceSnapshot => ({
    mode: "demo",
    projectName: "澄川数字体验中心",
    sourceLabel: "浏览器演示 · 本地保存",
    tasks: state.tasks,
    schedules: state.schedules,
    catalog: demoCatalog(),
    mapping: demoMapping(),
    needsConfiguration: false,
    configurationIssues: [],
  });

  return {
    mode: "demo",
    async load() {
      state = readStored();
      return snapshot();
    },
    async saveMapping() {
      // Demo fields are fixed; mapping is available in the Feishu runtime.
    },
    async createTask(values: TaskInput, tasks: Task[]) {
      const task: Task = {
        ...values,
        id: newId("demo-task"),
        code: nextTaskCode(tasks, values.parentId),
        sortOrder: Math.max(-1, ...tasks.map((item) => item.sortOrder)) + 1,
        expanded: true,
      };
      state = { ...state, tasks: renumberTasks([...tasks, task]) };
      persist();
      return state.tasks.find((item) => item.id === task.id)!;
    },
    async updateTask(id, values, tasks) {
      let next = tasks.map((task) => task.id === id ? { ...task, ...values } : task);
      if (values.parentId !== undefined) next = renumberTasks(next);
      state = { ...state, tasks: next };
      persist();
    },
    async deleteTask(id, tasks, schedules) {
      const ids = descendantIds(tasks, id);
      state = {
        tasks: renumberTasks(tasks.filter((task) => !ids.has(task.id))),
        schedules: schedules.filter((schedule) => !ids.has(schedule.taskId)),
      };
      persist();
      return ids.size;
    },
    async createSchedule(values: ScheduleInput, schedules: Schedule[]) {
      const schedule: Schedule = {
        ...values,
        id: newId("demo-schedule"),
        sortOrder: Math.max(-1, ...schedules.map((item) => item.sortOrder)) + 1,
      };
      state = { ...state, schedules: [...schedules, schedule] };
      persist();
      return schedule;
    },
    async updateSchedule(id, values) {
      state = {
        ...state,
        schedules: state.schedules.map((schedule) => schedule.id === id ? { ...schedule, ...values } : schedule),
      };
      persist();
    },
    async deleteSchedule(id) {
      state = { ...state, schedules: state.schedules.filter((schedule) => schedule.id !== id) };
      persist();
    },
    subscribe(listener) {
      const handler = (event: StorageEvent) => {
        if (event.key === STORAGE_KEY) listener();
      };
      window.addEventListener("storage", handler);
      return () => window.removeEventListener("storage", handler);
    },
    async resetDemo() {
      state = seedWorkspace();
      persist();
    },
  };
}
