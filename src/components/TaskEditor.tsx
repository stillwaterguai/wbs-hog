import { useState } from "react";
import { Link2, Loader2, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  STATUS_LABELS,
  createsDependencyCycle,
  dependencyIssue,
  descendantIds,
  type Schedule,
  type Task,
  type TaskInput,
} from "@/lib/wbs";

interface TaskEditorProps {
  open: boolean;
  task: Task | null;
  allTasks: Task[];
  schedules: Schedule[];
  weekendWork: boolean;
  parentTask?: Task | null;
  pending?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (values: TaskInput) => void;
  onDelete?: () => void;
}

export function TaskEditor({
  open,
  task,
  allTasks,
  schedules,
  weekendWork,
  parentTask,
  pending,
  onOpenChange,
  onSave,
  onDelete,
}: TaskEditorProps) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [owner, setOwner] = useState(task?.owner ?? "未分配");
  const [status, setStatus] = useState<Task["status"]>(task?.status ?? "todo");
  const [progress, setProgress] = useState(task?.progress ?? 0);
  const [parentId, setParentId] = useState<string | null>(task?.parentId ?? parentTask?.id ?? null);
  const [predecessorId, setPredecessorId] = useState<string | null>(task?.predecessorId ?? null);
  const [deliverable, setDeliverable] = useState(task?.deliverable ?? "");
  const [acceptance, setAcceptance] = useState(task?.acceptance ?? "");
  const [error, setError] = useState("");
  const excludedIds = task ? descendantIds(allTasks, task.id) : new Set<string>();
  const hasChildren = Boolean(task && allTasks.some((candidate) => candidate.parentId === task.id));
  const parentIds = new Set(allTasks.map((candidate) => candidate.parentId).filter(Boolean));
  const parentOptions = allTasks
    .filter((candidate) => !excludedIds.has(candidate.id))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const predecessorOptions = allTasks
    .filter((candidate) => candidate.id !== task?.id && !parentIds.has(candidate.id))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const issue = task ? dependencyIssue(task, allTasks, schedules, weekendWork) : null;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("请输入任务名称");
      return;
    }
    if (!owner.trim()) {
      setError("请输入负责人，或填写“未分配”");
      return;
    }
    if (task && createsDependencyCycle(allTasks, task.id, predecessorId)) {
      setError("前置依赖不能形成循环，请重新选择");
      return;
    }
    onSave({
      title: title.trim(),
      owner: owner.trim(),
      status,
      progress,
      parentId,
      predecessorId: hasChildren ? null : predecessorId,
      deliverable: deliverable.trim() || null,
      acceptance: acceptance.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="editor-dialog">
        <DialogHeader>
          <div className="editor-kicker">{task ? `${task.code} · 编辑任务` : parentTask ? `${parentTask.code} · 新建子任务` : "新建顶层任务"}</div>
          <DialogTitle className="editor-title">{task ? "任务详情" : "添加到工作分解"}</DialogTitle>
          <DialogDescription>维护分解层级、执行逻辑与交付定义；父级进度按 100% 规则自动汇集。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="editor-form">
          <div className="field-group">
            <Label htmlFor="task-title">任务名称</Label>
            <Input id="task-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：核心页面设计" autoFocus maxLength={255} />
          </div>
          <div className="field-group">
            <Label htmlFor="task-parent">上级任务</Label>
            <select
              id="task-parent"
              className="form-select parent-select"
              value={parentId ?? ""}
              onChange={(event) => setParentId(event.target.value || null)}
            >
              <option value="">无上级 · 作为顶层任务</option>
              {parentOptions.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.code} · {candidate.title}</option>
              ))}
            </select>
            <p className="field-help">更换上级会同步更新整个子树的 WBS 编码，且不会形成循环层级。</p>
          </div>
          <div className="editor-two-columns">
            <div className="field-group">
              <Label htmlFor="task-owner">负责人</Label>
              <Input id="task-owner" value={owner} onChange={(event) => setOwner(event.target.value)} maxLength={80} />
            </div>
            <div className="field-group">
              <Label htmlFor="task-status">任务状态</Label>
              <select id="task-status" className="form-select" value={status} onChange={(event) => setStatus(event.target.value as Task["status"])}>
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {hasChildren ? (
            <div className="rollup-progress-card">
              <span>父级自动进度</span>
              <strong>{task?.progress ?? 0}%</strong>
              <p>按直接下级的排期工作日加权汇总；未排期工作包等权计算。父级不单独填写进度。</p>
            </div>
          ) : (
            <>
              <div className="field-group">
                <div className="flex items-center justify-between">
                  <Label htmlFor="task-progress">完成进度</Label>
                  <span className="progress-value">{progress}%</span>
                </div>
                <input id="task-progress" className="progress-slider" type="range" min="0" max="100" step="5" value={progress} onChange={(event) => setProgress(Number(event.target.value))} />
                <div className="range-labels"><span>未开始</span><span>全部完成</span></div>
              </div>
              <div className="field-group">
                <Label htmlFor="task-predecessor"><Link2 size={14} />前置任务 · 完成—开始</Label>
                <select
                  id="task-predecessor"
                  className="form-select parent-select"
                  value={predecessorId ?? ""}
                  onChange={(event) => setPredecessorId(event.target.value || null)}
                >
                  <option value="">无前置任务</option>
                  {predecessorOptions.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>{candidate.code} · {candidate.title}</option>
                  ))}
                </select>
                <p className="field-help">前置工作包完成后的下一个工作日才可开始；提前排期会标记冲突，不会擅自改期。</p>
                {issue && (
                  <p className="dependency-warning" role="alert">
                    <TriangleAlert size={14} />当前早于“{issue.predecessorTitle}”完成后的可开始日期 {issue.expectedStart}。
                  </p>
                )}
              </div>
            </>
          )}
          <details className="wbs-dictionary" open={Boolean(deliverable || acceptance)}>
            <summary>WBS 字典 · 交付物与验收标准{(deliverable || acceptance) && <span>已填写</span>}</summary>
            <div className="dictionary-fields">
              <div className="field-group">
                <Label htmlFor="task-deliverable">交付物 <span className="optional-label">建议填写</span></Label>
                <Textarea id="task-deliverable" value={deliverable} onChange={(event) => setDeliverable(event.target.value)} placeholder="例如：核心页面高保真设计稿与可交互原型" rows={2} maxLength={4000} />
              </div>
              <div className="field-group">
                <Label htmlFor="task-acceptance">验收标准 <span className="optional-label">建议填写</span></Label>
                <Textarea id="task-acceptance" value={acceptance} onChange={(event) => setAcceptance(event.target.value)} placeholder="例如：覆盖约定页面与状态，通过产品、设计、开发三方评审" rows={2} maxLength={4000} />
              </div>
            </div>
          </details>
          {error && <p className="form-error" role="alert">{error}</p>}
          <DialogFooter className="editor-footer">
            {task && onDelete && <Button type="button" variant="ghost" className="delete-button" onClick={onDelete}><Trash2 size={16} />删除任务</Button>}
            <div className="footer-actions">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button type="submit" className="primary-button" disabled={pending}>{pending && <Loader2 className="animate-spin" size={16} />}保存任务</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
