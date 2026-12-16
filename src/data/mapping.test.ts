import { describe, expect, it } from "vitest";
import { emptyMapping, type TableMeta } from "./types";
import { initialMapping, suggestMapping, validateMapping } from "./mapping";

const catalog: TableMeta[] = [
  {
    id: "tbl_tasks",
    name: "WBS 任务",
    fields: [
      { id: "fld_title", name: "任务名称", type: 1, isPrimary: true },
      { id: "fld_parent", name: "上级任务", type: 18, isPrimary: false },
      { id: "fld_progress", name: "进度", type: 2, isPrimary: false },
      { id: "fld_status", name: "状态", type: 3, isPrimary: false },
    ],
  },
  {
    id: "tbl_schedules",
    name: "日程",
    fields: [
      { id: "fld_schedule_title", name: "日程名称", type: 1, isPrimary: true },
      { id: "fld_task", name: "所属任务", type: 21, isPrimary: false },
      { id: "fld_start", name: "开始日期", type: 5, isPrimary: false },
      { id: "fld_end", name: "结束日期", type: 5, isPrimary: false },
    ],
  },
];

describe("飞书字段映射", () => {
  it("按中文表名和字段名自动匹配", () => {
    const mapping = initialMapping(catalog, "tbl_schedules");

    expect(mapping.taskTableId).toBe("tbl_tasks");
    expect(mapping.scheduleTableId).toBe("tbl_schedules");
    expect(mapping.task.title).toBe("fld_title");
    expect(mapping.task.parentId).toBe("fld_parent");
    expect(mapping.schedule.taskId).toBe("fld_task");
    expect(validateMapping(mapping, catalog)).toEqual([]);
  });

  it("列出所有缺失的必需字段", () => {
    const mapping = emptyMapping();
    mapping.taskTableId = "tbl_tasks";
    mapping.scheduleTableId = "tbl_schedules";
    const issues = validateMapping(mapping, catalog);

    expect(issues).toContain("任务表未映射“任务名称”");
    expect(issues).toContain("任务表未映射“上级任务”");
    expect(issues).toContain("日程表未映射“日程名称”");
    expect(issues).toContain("日程表未映射“所属任务（关联）”");
    expect(issues).toContain("日程表未映射“开始日期”");
    expect(issues).toContain("日程表未映射“结束日期”");
  });

  it("拒绝相同数据表和不匹配的字段类型", () => {
    const mapping = suggestMapping(catalog, "tbl_tasks", "tbl_tasks");
    mapping.schedule.title = "fld_title";
    mapping.schedule.taskId = "fld_title";
    mapping.schedule.startDate = "fld_progress";
    mapping.schedule.endDate = "fld_parent";
    const issues = validateMapping(mapping, catalog);

    expect(issues).toContain("任务表与日程表必须是两张不同的数据表");
    expect(issues).toContain("日程表“所属任务（关联）”字段类型不匹配");
    expect(issues).toContain("日程表“开始日期”字段类型不匹配");
    expect(issues).toContain("日程表“结束日期”字段类型不匹配");
  });
});
