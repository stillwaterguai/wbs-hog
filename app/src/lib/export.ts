import type { Schedule, Task } from "./wbs";
import { STATUS_LABELS } from "./wbs";

function download(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportJSON(tasks: Task[], schedules: Schedule[]) {
  download(JSON.stringify({ exportedAt: new Date().toISOString(), tasks, schedules }, null, 2), "application/json;charset=utf-8", "序WBS-项目数据.json");
}

export function exportCSV(tasks: Task[], schedules: Schedule[]) {
  const taskMap = new Map(tasks.map((task) => [task.id, task]));
  const rows = [
    ["WBS编码", "任务名称", "负责人", "状态", "进度", "日程名称", "开始日期", "结束日期", "日程类型"],
    ...schedules.map((schedule) => {
      const task = taskMap.get(schedule.taskId);
      return [
        task?.code ?? "",
        task?.title ?? "",
        task?.owner ?? "",
        STATUS_LABELS[task?.status ?? "todo"],
        String(task?.progress ?? 0),
        schedule.title,
        schedule.startDate,
        schedule.endDate,
        schedule.kind,
      ];
    }),
  ];
  const csv = rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\n");
  download(`\ufeff${csv}`, "text/csv;charset=utf-8", "序WBS-日程清单.csv");
}
