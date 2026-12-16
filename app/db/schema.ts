import {
  bigint,
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

export const tasks = mysqlTable(
  "wbs_tasks",
  {
    id: serial("id").primaryKey(),
    parentId: bigint("parent_id", { mode: "number", unsigned: true }),
    predecessorId: bigint("predecessor_id", { mode: "number", unsigned: true }),
    code: varchar("code", { length: 40 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    owner: varchar("owner", { length: 80 }).notNull().default("未分配"),
    deliverable: text("deliverable"),
    acceptance: text("acceptance"),
    status: mysqlEnum("status", ["todo", "active", "done", "risk"])
      .notNull()
      .default("todo"),
    progress: int("progress").notNull().default(0),
    sortOrder: int("sort_order").notNull().default(0),
    expanded: boolean("expanded").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("wbs_tasks_parent_idx").on(table.parentId),
    index("wbs_tasks_predecessor_idx").on(table.predecessorId),
  ],
);

export const schedules = mysqlTable(
  "wbs_schedules",
  {
    id: serial("id").primaryKey(),
    taskId: bigint("task_id", { mode: "number", unsigned: true }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    startDate: varchar("start_date", { length: 10 }).notNull(),
    endDate: varchar("end_date", { length: 10 }).notNull(),
    kind: mysqlEnum("kind", ["planned", "actual", "milestone"])
      .notNull()
      .default("planned"),
    color: varchar("color", { length: 24 }).notNull().default("lime"),
    notes: text("notes"),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("wbs_schedules_task_idx").on(table.taskId)],
);

export type Task = typeof tasks.$inferSelect;
export type Schedule = typeof schedules.$inferSelect;
