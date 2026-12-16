import { describe, expect, it } from "vitest";
import {
  createsDependencyCycle,
  descendantIds,
  flattenTasks,
  nextTaskCode,
  renumberTasks,
  scheduleLanes,
  type Schedule,
  type Task,
} from "./wbs";

function task(id: string, parentId: string | null = null, sortOrder = 0): Task {
  return {
    id,
    parentId,
    predecessorId: null,
    code: "",
    title: id,
    owner: "未分配",
    deliverable: null,
    acceptance: null,
    status: "todo",
    progress: 0,
    sortOrder,
    expanded: true,
  };
}

function schedule(id: string, startDate: string, endDate = startDate): Schedule {
  return {
    id,
    taskId: "rec_task",
    title: id,
    startDate,
    endDate,
    kind: "planned",
    color: "lime",
    notes: null,
    sortOrder: 0,
  };
}

describe("字符串记录 ID 与 WBS 层级", () => {
  it("不会把飞书 recordId 或数字形态字符串转换成数字", () => {
    const tasks = [
      task("rec_root"),
      task("0002", "rec_root", 1),
      task("0010", "rec_root", 0),
      task("rec_grandchild", "0002"),
    ];

    expect(flattenTasks(tasks).map(({ task: item }) => item.id)).toEqual([
      "rec_root",
      "0010",
      "0002",
      "rec_grandchild",
    ]);
    expect([...descendantIds(tasks, "rec_root")]).toEqual([
      "rec_root",
      "0002",
      "0010",
      "rec_grandchild",
    ]);
  });

  it("按同级排序重算整棵子树的编码，并给出下一项编码", () => {
    const tasks = [
      task("rec_b", null, 1),
      task("rec_a", null, 0),
      task("rec_a2", "rec_a", 1),
      task("rec_a1", "rec_a", 0),
    ];
    const renumbered = renumberTasks(tasks);
    const codes = Object.fromEntries(renumbered.map((item) => [item.id, item.code]));

    expect(codes).toEqual({
      rec_a: "01",
      rec_a1: "01.1",
      rec_a2: "01.2",
      rec_b: "02",
    });
    expect(nextTaskCode(renumbered, "rec_a")).toBe("01.3");
    expect(nextTaskCode(renumbered, null)).toBe("03");
  });
});

describe("依赖与日程分轨", () => {
  it("拦截自依赖和间接循环，同时允许普通完成—开始依赖", () => {
    const tasks = [task("rec_a"), task("rec_b"), task("rec_c")];
    tasks[1].predecessorId = "rec_a";
    tasks[2].predecessorId = "rec_b";

    expect(createsDependencyCycle(tasks, "rec_a", "rec_a")).toBe(true);
    expect(createsDependencyCycle(tasks, "rec_a", "rec_c")).toBe(true);
    expect(createsDependencyCycle(tasks, "rec_c", null)).toBe(false);
    expect(createsDependencyCycle(tasks, "rec_c", "rec_a")).toBe(false);
  });

  it("同日开始的日程按字符串 ID 稳定排序并分配到不同轨道", () => {
    const result = scheduleLanes([
      schedule("rec_z", "2026-12-16"),
      schedule("rec_a", "2026-12-16"),
      schedule("rec_next", "2026-12-17"),
    ]);

    expect(result.count).toBe(2);
    expect(result.lanes.get("rec_a")).toBe(0);
    expect(result.lanes.get("rec_z")).toBe(1);
    expect(result.lanes.get("rec_next")).toBe(0);
  });
});
