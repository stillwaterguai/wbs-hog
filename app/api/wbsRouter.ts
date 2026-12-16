import { z } from "zod";
import { eq } from "drizzle-orm";
import { schedules, tasks } from "@db/schema";
import { createRouter, publicQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { deleteTaskTree, getWorkspace, moveTask, nextTaskIdentity, removeSchedule, validateTaskDefinition } from "./queries/wbs";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD");
const statusSchema = z.enum(["todo", "active", "done", "risk"]);
const kindSchema = z.enum(["planned", "actual", "milestone"]);
const colorSchema = z.enum(["lime", "charcoal", "sage", "terracotta", "blue"]);

const taskFields = {
  title: z.string().trim().min(1, "请输入任务名称").max(255),
  owner: z.string().trim().min(1).max(80),
  status: statusSchema,
  progress: z.number().int().min(0).max(100),
  expanded: z.boolean(),
  deliverable: z.string().max(4000).nullable(),
  acceptance: z.string().max(4000).nullable(),
};

const scheduleFields = {
  title: z.string().trim().min(1, "请输入日程名称").max(255),
  startDate: dateSchema,
  endDate: dateSchema,
  kind: kindSchema,
  color: colorSchema,
  notes: z.string().max(4000).nullable(),
};

export const wbsRouter = createRouter({
  workspace: publicQuery.query(() => getWorkspace()),

  createTask: publicQuery
    .input(z.object({
      parentId: z.number().int().positive().nullable().optional(),
      title: z.string().trim().min(1).max(255).default("新任务"),
      owner: z.string().trim().min(1).max(80).default("未分配"),
      status: statusSchema.default("todo"),
      progress: z.number().int().min(0).max(100).default(0),
      predecessorId: z.number().int().positive().nullable().default(null),
      deliverable: z.string().max(4000).nullable().default(null),
      acceptance: z.string().max(4000).nullable().default(null),
    }))
    .mutation(async ({ input }) => {
      await validateTaskDefinition(null, input.predecessorId);
      const identity = await nextTaskIdentity(input.parentId);
      const [result] = await getDb().insert(tasks).values({
        parentId: input.parentId ?? null,
        predecessorId: input.predecessorId,
        code: identity.code,
        title: input.title,
        owner: input.owner,
        deliverable: input.deliverable,
        acceptance: input.acceptance,
        status: input.status,
        progress: input.progress,
        sortOrder: identity.sortOrder,
      }).$returningId();
      if (input.parentId) {
        await getDb().update(tasks).set({ predecessorId: null }).where(eq(tasks.id, input.parentId));
      }
      return getDb().select().from(tasks).where(eq(tasks.id, result.id)).limit(1);
    }),

  updateTask: publicQuery
    .input(z.object({
      id: z.number().int().positive(),
      parentId: z.number().int().positive().nullable().optional(),
      predecessorId: z.number().int().positive().nullable().optional(),
      ...taskFields,
    }).partial().required({ id: true }))
    .mutation(async ({ input }) => {
      const { id, parentId, predecessorId, ...values } = input;
      const [current] = await getDb().select().from(tasks).where(eq(tasks.id, id)).limit(1);
      if (!current) throw new Error("任务不存在");
      if (predecessorId !== undefined) await validateTaskDefinition(id, predecessorId);
      if (parentId !== undefined && current.parentId !== parentId) await moveTask(id, parentId);
      if (Object.keys(values).length || predecessorId !== undefined) {
        await getDb().update(tasks).set({
          ...values,
          ...(predecessorId !== undefined ? { predecessorId } : {}),
          updatedAt: new Date(),
        }).where(eq(tasks.id, id));
      }
      return { id };
    }),

  deleteTask: publicQuery
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => deleteTaskTree(input.id)),

  createSchedule: publicQuery
    .input(
      z.object({ taskId: z.number().int().positive(), ...scheduleFields }).refine(
        (value) => value.startDate <= value.endDate,
        { message: "结束日期不能早于开始日期", path: ["endDate"] },
      ).refine(
        (value) => value.kind !== "milestone" || value.startDate === value.endDate,
        { message: "里程碑应使用同一个开始和结束日期", path: ["endDate"] },
      ),
    )
    .mutation(async ({ input }) => {
      const [result] = await getDb().insert(schedules).values(input).$returningId();
      return getDb().select().from(schedules).where(eq(schedules.id, result.id)).limit(1);
    }),

  updateSchedule: publicQuery
    .input(
      z.object({ id: z.number().int().positive(), ...scheduleFields })
        .partial()
        .required({ id: true })
        .refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, {
          message: "结束日期不能早于开始日期",
          path: ["endDate"],
        }),
    )
    .mutation(async ({ input }) => {
      const { id, ...values } = input;
      if (values.startDate || values.endDate || values.kind) {
        const [current] = await getDb().select().from(schedules).where(eq(schedules.id, id)).limit(1);
        if (!current) throw new Error("日程不存在");
        const kind = values.kind ?? current.kind;
        const startDate = values.startDate ?? current.startDate;
        let endDate = values.endDate ?? current.endDate;
        if (kind === "milestone") {
          values.startDate = startDate;
          values.endDate = startDate;
          endDate = startDate;
        }
        if (startDate > endDate) throw new Error("结束日期不能早于开始日期");
      }
      await getDb().update(schedules).set({ ...values, updatedAt: new Date() }).where(eq(schedules.id, id));
      return { id };
    }),

  deleteSchedule: publicQuery
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => removeSchedule(input.id)),
});
