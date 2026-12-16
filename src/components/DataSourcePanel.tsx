import { useEffect, useState } from "react";
import { CheckCircle2, Database, Loader2, RotateCcw, Sparkles, TableProperties, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SCHEDULE_FIELD_RULES, TASK_FIELD_RULES, suggestMapping, validateMapping } from "@/data/mapping";
import { SCHEDULE_FIELD_KEYS, TASK_FIELD_KEYS, type FieldMapping, type TableMeta, type WorkspaceSnapshot } from "@/data/types";

interface DataSourcePanelProps {
  open: boolean;
  workspace: WorkspaceSnapshot;
  pending: boolean;
  error?: string;
  onOpenChange: (open: boolean) => void;
  onSave: (mapping: FieldMapping) => Promise<unknown>;
  onReset: () => Promise<unknown>;
  onRefresh: () => Promise<void>;
}

function FieldSelect({
  table,
  value,
  label,
  required,
  types,
  onChange,
}: {
  table?: TableMeta;
  value: string;
  label: string;
  required: boolean;
  types: readonly number[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="mapping-field">
      <span>{label}{required && <b>必需</b>}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{required ? "请选择字段" : "不映射 · 使用默认值"}</option>
        {table?.fields.filter((field) => types.includes(field.type)).map((field) => (
          <option key={field.id} value={field.id}>{field.name}</option>
        ))}
      </select>
    </label>
  );
}

export function DataSourcePanel({
  open,
  workspace,
  pending,
  error,
  onOpenChange,
  onSave,
  onReset,
  onRefresh,
}: DataSourcePanelProps) {
  const [draft, setDraft] = useState<FieldMapping>(workspace.mapping);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (open) setDraft(workspace.mapping);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, workspace.mapping]);
  const issues = validateMapping(draft, workspace.catalog);
  const taskTable = workspace.catalog.find((table) => table.id === draft.taskTableId);
  const scheduleTable = workspace.catalog.find((table) => table.id === draft.scheduleTableId);

  const chooseTables = (taskTableId: string, scheduleTableId: string) => {
    setDraft(suggestMapping(workspace.catalog, taskTableId, scheduleTableId, draft));
  };

  const save = async () => {
    try {
      await onSave(draft);
      onOpenChange(false);
    } catch {
      // The workspace displays the write error and keeps the draft open.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="data-source-dialog">
        <DialogHeader>
          <div className="editor-kicker"><TableProperties size={14} />多维表格数据源</div>
          <DialogTitle className="editor-title">{workspace.mode === "feishu" ? "数据表与字段映射" : "浏览器演示数据源"}</DialogTitle>
          <DialogDescription>
            {workspace.mode === "feishu"
              ? "直接读取当前 Base 的任务表和日程表；新增、编辑与拖拽结果写回原记录。"
              : "当前未连接飞书。演示数据仅保存在此浏览器，不会上传或修改任何多维表格。"}
          </DialogDescription>
        </DialogHeader>

        {workspace.mode === "demo" ? (
          <div className="demo-source-content">
            <div className="demo-source-notice"><Database size={20} /><div><strong>完整交互演示</strong><p>可以测试层级、排期、依赖、里程碑和导出。在多维表格里以自定义插件打开后，同一界面会切换为真实 Base 数据源。</p></div></div>
            <div className="demo-schema-grid">
              <section><span>任务表</span><strong>{workspace.catalog[0]?.name}</strong><p>任务名称、上级任务、前置任务、状态、进度、交付物与验收标准等字段。</p></section>
              <section><span>日程表</span><strong>{workspace.catalog[1]?.name}</strong><p>通过“所属任务”关联任务表，以多行记录支持同一任务的多段日程。</p></section>
            </div>
            <div className="source-action-row">
              <Button variant="outline" onClick={() => void onRefresh()} disabled={pending}><RotateCcw size={15} />重新读取</Button>
              <Button variant="outline" onClick={() => {
                if (window.confirm("恢复内置演示项目？当前浏览器中的演示修改会被替换。")) void onReset();
              }} disabled={pending}><Sparkles size={15} />恢复演示数据</Button>
            </div>
          </div>
        ) : (
          <div className="mapping-content">
            <div className="mapping-table-selects">
              <label><span>任务数据表</span><select value={draft.taskTableId} onChange={(event) => chooseTables(event.target.value, draft.scheduleTableId)}><option value="">请选择</option>{workspace.catalog.map((table) => <option key={table.id} value={table.id}>{table.name}</option>)}</select></label>
              <label><span>日程数据表</span><select value={draft.scheduleTableId} onChange={(event) => chooseTables(draft.taskTableId, event.target.value)}><option value="">请选择</option>{workspace.catalog.map((table) => <option key={table.id} value={table.id}>{table.name}</option>)}</select></label>
              <Button type="button" variant="outline" onClick={() => setDraft(suggestMapping(workspace.catalog, draft.taskTableId, draft.scheduleTableId))}><Sparkles size={15} />按名称匹配</Button>
            </div>
            <div className="mapping-columns">
              <section>
                <div className="mapping-section-heading"><strong>任务字段</strong><span>{taskTable?.name ?? "未选择"}</span></div>
                {TASK_FIELD_KEYS.map((key) => {
                  const rule = TASK_FIELD_RULES[key];
                  return <FieldSelect key={key} table={taskTable} value={draft.task[key]} label={rule.label} required={rule.required} types={rule.types} onChange={(value) => setDraft((current) => ({ ...current, task: { ...current.task, [key]: value } }))} />;
                })}
              </section>
              <section>
                <div className="mapping-section-heading"><strong>日程字段</strong><span>{scheduleTable?.name ?? "未选择"}</span></div>
                {SCHEDULE_FIELD_KEYS.map((key) => {
                  const rule = SCHEDULE_FIELD_RULES[key];
                  return <FieldSelect key={key} table={scheduleTable} value={draft.schedule[key]} label={rule.label} required={rule.required} types={rule.types} onChange={(value) => setDraft((current) => ({ ...current, schedule: { ...current.schedule, [key]: value } }))} />;
                })}
              </section>
            </div>
            <details className="mapping-help">
              <summary>字段类型与单选选项要求</summary>
              <p>上级任务、前置任务和所属任务须为关联字段；起止日期须为日期字段；进度为 0–100 的数字字段。</p>
              <p>状态选项：未开始、进行中、已完成、有风险。日程类型：计划、实际、里程碑。颜色：青柠、炭黑、灰绿、陶土、雾蓝。</p>
            </details>
            {issues.length > 0 ? (
              <div className="mapping-validation" role="alert"><TriangleAlert size={16} /><div><strong>还需完成 {issues.length} 项配置</strong>{issues.slice(0, 4).map((issue) => <p key={issue}>{issue}</p>)}</div></div>
            ) : (
              <div className="mapping-valid"><CheckCircle2 size={16} />映射完整，保存后将重新读取两张数据表。</div>
            )}
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <DialogFooter className="editor-footer">
          <span className="mapping-permission-note">写入需要 bitable:app 用户身份权限</span>
          <div className="footer-actions">
            <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
            {workspace.mode === "feishu" && <Button className="primary-button" disabled={pending || issues.length > 0} onClick={() => void save()}>{pending && <Loader2 size={15} className="animate-spin" />}保存并读取</Button>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
