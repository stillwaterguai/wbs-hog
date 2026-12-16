import { eq } from "drizzle-orm";
import { getDb } from "../api/queries/connection";
import { schedules, tasks } from "./schema";

const taskSeed = [
  { code: "01", title: "产品与体验定义", owner: "林炜", status: "active", progress: 68 },
  { code: "01.1", title: "用户研究", owner: "许言", status: "done", progress: 100 },
  { code: "01.2", title: "信息架构", owner: "林炜", status: "active", progress: 75 },
  { code: "01.3", title: "原型与可用性测试", owner: "许言", status: "active", progress: 45 },
  { code: "02", title: "视觉与交互设计", owner: "陈默", status: "active", progress: 42 },
  { code: "02.1", title: "设计系统", owner: "陈默", status: "active", progress: 70 },
  { code: "02.2", title: "核心页面设计", owner: "周序", status: "active", progress: 48 },
  { code: "02.3", title: "动效与响应式适配", owner: "周序", status: "risk", progress: 20 },
  { code: "03", title: "工程与交付", owner: "赵启", status: "active", progress: 18 },
  { code: "03.1", title: "Web 应用开发", owner: "赵启", status: "active", progress: 32 },
  { code: "03.2", title: "数据与接口联调", owner: "唐可", status: "todo", progress: 12 },
  { code: "03.3", title: "测试与发布", owner: "唐可", status: "todo", progress: 0 },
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

const dependencySeed = [
  ["核心页面设计", "信息架构"],
  ["测试与发布", "Web 应用开发"],
] as const;

const dictionarySeed = [
  ["用户研究", "用户研究报告与关键体验原则", "完成目标用户访谈，核心洞察经产品与业务负责人确认"],
  ["信息架构", "站点地图、任务流与内容清单", "核心任务路径完整，无孤立页面，通过产品与设计评审"],
  ["核心页面设计", "核心页面高保真设计稿与可交互原型", "覆盖约定页面和关键状态，通过产品、设计、开发三方评审"],
  ["设计系统", "基础组件库与使用规范", "核心组件状态齐全，命名一致，可直接用于页面开发与验收"],
  ["Web 应用开发", "可运行的 Web 应用与发布构建", "核心流程可用，生产构建通过，无阻断级缺陷"],
  ["测试与发布", "回归报告与正式发布版本", "核心用例全部通过，阻断级缺陷清零，发布检查单签署完成"],
] as const;

async function seed() {
  const db = getDb();
  const existing = await db.select({ id: tasks.id }).from(tasks).limit(1);
  if (existing.length) {
    console.log("Workspace already has data; seed skipped.");
    process.exit(0);
  }

  console.log("Seeding WBS workspace...");
  const ids = new Map<string, number>();
  for (const item of taskSeed) {
    const parentId = item.code.includes(".") ? ids.get(item.code.split(".")[0]) : null;
    const [result] = await db.insert(tasks).values({
      parentId,
      code: item.code,
      title: item.title,
      owner: item.owner,
      status: item.status,
      progress: item.progress,
      sortOrder: Number(item.code.replace(".", "")),
    }).$returningId();
    ids.set(item.code, result.id);
  }

  const titleToId = new Map(taskSeed.map((item) => [item.title, ids.get(item.code)!]));
  await db.insert(schedules).values(scheduleSeed.map(([taskTitle, title, startDate, endDate, kind, color], index) => ({
    taskId: titleToId.get(taskTitle)!,
    title,
    startDate,
    endDate,
    kind,
    color,
    sortOrder: index,
  })));
  for (const [taskTitle, predecessorTitle] of dependencySeed) {
    await db.update(tasks).set({ predecessorId: titleToId.get(predecessorTitle)! }).where(eq(tasks.id, titleToId.get(taskTitle)!));
  }
  for (const [taskTitle, deliverable, acceptance] of dictionarySeed) {
    await db.update(tasks).set({ deliverable, acceptance }).where(eq(tasks.id, titleToId.get(taskTitle)!));
  }
  console.log(`Seeded ${taskSeed.length} tasks and ${scheduleSeed.length} schedules.`);
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
