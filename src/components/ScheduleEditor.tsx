import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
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
import { isWorkingDate } from "@/lib/date";
import { COLOR_LABELS, KIND_LABELS, type Schedule, type ScheduleColor, type ScheduleInput, type Task } from "@/lib/wbs";

interface ScheduleEditorProps {
  open: boolean;
  schedule: Schedule | null;
  task: Task | null;
  initialDate: string;
  initialEndDate?: string;
  initialKind?: Schedule["kind"];
  initialTitle?: string;
  weekendWork: boolean;
  pending?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (values: ScheduleInput) => void;
  onDelete?: () => void;
}

export function ScheduleEditor({ open, schedule, task, initialDate, initialEndDate, initialKind = "planned", initialTitle = "", weekendWork, pending, onOpenChange, onSave, onDelete }: ScheduleEditorProps) {
  const [title, setTitle] = useState(schedule?.title ?? initialTitle);
  const [startDate, setStartDate] = useState(schedule?.startDate ?? initialDate);
  const [endDate, setEndDate] = useState(schedule?.endDate ?? initialEndDate ?? initialDate);
  const [kind, setKind] = useState<Schedule["kind"]>(schedule?.kind ?? initialKind);
  const [color, setColor] = useState<ScheduleColor>((schedule?.color as ScheduleColor | undefined) ?? (initialKind === "milestone" ? "blue" : "lime"));
  const [notes, setNotes] = useState(schedule?.notes ?? "");
  const [error, setError] = useState("");

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!task) return;
    if (!title.trim()) {
      setError("请输入日程名称");
      return;
    }
    if (!startDate || !endDate || startDate > endDate) {
      setError("结束日期不能早于开始日期");
      return;
    }
    if (!isWorkingDate(startDate, weekendWork) || !isWorkingDate(endDate, weekendWork)) {
      setError("当前未开启周末加班，请选择工作日，或在时间轴工具栏开启周末加班");
      return;
    }
    const milestoneDate = kind === "milestone" ? startDate : endDate;
    onSave({ taskId: task.id, title: title.trim(), startDate, endDate: milestoneDate, kind, color, notes: notes.trim() || null });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="editor-dialog schedule-editor">
        <DialogHeader>
          <div className="editor-kicker">{task ? `${task.code} · ${task.title}` : "日程"}</div>
          <DialogTitle className="editor-title">{schedule ? "编辑日程" : initialKind === "milestone" ? "添加里程碑" : "添加一段日程"}</DialogTitle>
          <DialogDescription>同一任务可添加多段日程；里程碑以菱形标记，并自动汇集到各级父任务。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="editor-form">
          <div className="field-group">
            <Label htmlFor="schedule-title">日程名称</Label>
            <Input id="schedule-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：第二轮设计评审" autoFocus maxLength={255} />
          </div>
          <div className="editor-two-columns">
            <div className="field-group">
              <Label htmlFor="schedule-start">{kind === "milestone" ? "里程碑日期" : "开始日期"}</Label>
              <Input id="schedule-start" type="date" value={startDate} onChange={(event) => {
                setStartDate(event.target.value);
                if (kind === "milestone" || event.target.value > endDate) setEndDate(event.target.value);
              }} />
            </div>
            {kind !== "milestone" && (
              <div className="field-group">
                <Label htmlFor="schedule-end">结束日期</Label>
                <Input id="schedule-end" type="date" value={endDate} min={startDate} onChange={(event) => setEndDate(event.target.value)} />
              </div>
            )}
          </div>
          <div className="field-group">
            <Label htmlFor="schedule-kind">日程类型</Label>
            <select id="schedule-kind" className="form-select" value={kind} onChange={(event) => {
              const nextKind = event.target.value as Schedule["kind"];
              setKind(nextKind);
              if (nextKind === "milestone") {
                setEndDate(startDate);
                if (!title.trim() && task) setTitle(`${task.title} · 里程碑`);
              }
            }}>
              {Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="field-group">
            <Label>标记颜色</Label>
            <div className="color-options">
              {Object.entries(COLOR_LABELS).map(([value, label]) => (
                <button key={value} type="button" className={`color-option ${color === value ? "selected" : ""}`} onClick={() => setColor(value as ScheduleColor)} aria-pressed={color === value}>
                  <span className={`schedule-color color-${value}`} />{label}
                </button>
              ))}
            </div>
          </div>
          <div className="field-group">
            <Label htmlFor="schedule-notes">备注 <span className="optional-label">选填</span></Label>
            <Textarea id="schedule-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="补充交付物、依赖或会议信息" rows={3} maxLength={4000} />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <DialogFooter className="editor-footer">
            {schedule && onDelete && <Button type="button" variant="ghost" className="delete-button" onClick={onDelete}><Trash2 size={16} />删除日程</Button>}
            <div className="footer-actions">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button type="submit" className="primary-button" disabled={pending}>{pending && <Loader2 className="animate-spin" size={16} />}保存日程</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
