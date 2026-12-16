import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Columns3,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  Filter,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  TableProperties,
  TriangleAlert,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { DataSourcePanel } from "@/components/DataSourcePanel";
import { ScheduleEditor } from "@/components/ScheduleEditor";
import { TaskEditor } from "@/components/TaskEditor";
import { TimelineWorkspace, type TimelineHandle } from "@/components/TimelineWorkspace";
import { normalizeRange, toISODate } from "@/lib/date";
import { exportCSV, exportJSON } from "@/lib/export";
import {
  STATUS_LABELS,
  dependencyIssue,
  dependencyIssues,
  flattenTasks,
  matchingTaskIds,
  rollupProgress,
  taskDateRange,
  type Schedule,
  type ScheduleInput,
  type Task,
  type TaskInput,
} from "@/lib/wbs";
import { useWorkspace } from "@/data/useWorkspace";
import type { FieldMapping } from "@/data/types";
import "../App.css";

function useViewPreference<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return saved === null ? initialValue : JSON.parse(saved) as T;
    } catch {
      return initialValue;
    }
  });
  useEffect(() => {
    window.localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

export default function Home() {
  const {
    workspace,
    isLoading,
    isFetching,
    pending,
    error,
    refresh,
    createTask,
    updateTask,
    deleteTask,
    createSchedule,
    updateSchedule,
    deleteSchedule,
    saveMapping,
    resetDemo,
  } = useWorkspace();
  const timelineRef = useRef<TimelineHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [zoom, setZoom] = useState<"day" | "week">("day");
  const [dataSourceOpen, setDataSourceOpen] = useState(false);
  const [scale, setScale] = useState(() => {
    const saved = Number(window.localStorage.getItem("wbs-timeline-scale"));
    return Number.isFinite(saved) && saved >= 0.5 && saved <= 2 ? saved : 1;
  });
  const [weekendWork, setWeekendWork] = useState(() => window.localStorage.getItem("wbs-weekend-work") === "true");
  const [summaryUnit, setSummaryUnit] = useState<"day" | "week">(() =>
    window.localStorage.getItem("wbs-summary-unit") === "week" ? "week" : "day",
  );
  const [summaryTemplate, setSummaryTemplate] = useState(() =>
    window.localStorage.getItem("wbs-summary-template") ?? "{name} · {progress}% · {duration}",
  );
  const [showDependencies, setShowDependencies] = useState(() => window.localStorage.getItem("wbs-show-dependencies") !== "false");
  const [showMilestones, setShowMilestones] = useState(() => window.localStorage.getItem("wbs-show-milestones") !== "false");
  const [showStats, setShowStats] = useViewPreference("wbs-view-show-stats-v1", true);
  const [showSearch, setShowSearch] = useViewPreference("wbs-view-show-search-v1", true);
  const [showTimelineTools, setShowTimelineTools] = useViewPreference("wbs-view-show-tools-v1", true);
  const [showOwners, setShowOwners] = useViewPreference("wbs-view-show-owners-v1", true);
  const [dependencyEditing, setDependencyEditing] = useViewPreference("wbs-view-dependency-editing-v1", false);
  const [hiddenTaskIds, setHiddenTaskIds] = useViewPreference<string[]>("wbs-view-hidden-tasks-v1", []);
  const [focusMode, setFocusMode] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [taskEditor, setTaskEditor] = useState<{ open: boolean; task: Task | null; parentTask: Task | null }>({ open: false, task: null, parentTask: null });
  const [scheduleEditor, setScheduleEditor] = useState<{
    open: boolean;
    schedule: Schedule | null;
    task: Task | null;
    initialDate: string;
    initialEndDate: string;
    initialKind?: Schedule["kind"];
    initialTitle?: string;
  }>({ open: false, schedule: null, task: null, initialDate: toISODate(new Date()), initialEndDate: toISODate(new Date()) });

  const rawTasks = useMemo(() => workspace?.tasks ?? [], [workspace]);
  const schedules = useMemo(() => workspace?.schedules ?? [], [workspace]);
  const tasks = useMemo(() => {
    const rollups = rollupProgress(rawTasks, schedules, weekendWork);
    return rawTasks.map((task) => ({ ...task, progress: rollups.get(task.id)?.progress ?? task.progress }));
  }, [rawTasks, schedules, weekendWork]);
  const issues = useMemo(() => dependencyIssues(tasks, schedules, weekendWork), [tasks, schedules, weekendWork]);
  const filteredIds = useMemo(() => matchingTaskIds(tasks, search, status), [tasks, search, status]);
  const visibleIds = useMemo(() => {
    const taskIds = new Set(tasks.map((task) => task.id));
    const hidden = new Set(hiddenTaskIds.filter((id) => taskIds.has(id)));
    const ids = filteredIds ? new Set(filteredIds) : taskIds;
    hidden.forEach((id) => ids.delete(id));
    return ids;
  }, [tasks, filteredIds, hiddenTaskIds]);
  const hiddenTasks = useMemo(() => tasks.filter((task) => hiddenTaskIds.includes(task.id)), [tasks, hiddenTaskIds]);
  const visibleTasks = useMemo(() => flattenTasks(tasks, visibleIds), [tasks, visibleIds]);
  const milestoneTasks = useMemo(() => tasks.filter((task) => visibleIds.has(task.id)), [tasks, visibleIds]);
  const todayISO = toISODate(new Date());
  const syncing = isFetching || pending > 0;

  const showError = (cause: unknown) => {
    const message = cause instanceof Error ? cause.message : String(cause);
    toast.error("保存失败", { description: message });
  };

  const stats = useMemo(() => {
    const parentIds = new Set(tasks.map((task) => task.parentId).filter(Boolean));
    const leaves = tasks.filter((task) => !parentIds.has(task.id));
    const roots = tasks.filter((task) => !task.parentId);
    const rollups = rollupProgress(tasks, schedules, weekendWork);
    const totalWeight = roots.reduce((sum, task) => sum + (rollups.get(task.id)?.weight ?? 1), 0);
    const overall = totalWeight
      ? Math.round(roots.reduce((sum, task) => {
        const rollup = rollups.get(task.id);
        return sum + task.progress * (rollup?.weight ?? 1);
      }, 0) / totalWeight)
      : 0;
    return {
      overall,
      leafCount: leaves.length,
      done: leaves.filter((task) => task.status === "done").length,
      risks: tasks.filter((task) => task.status === "risk").length,
      scheduleCount: schedules.length,
      dependencyCount: tasks.filter((task) => task.predecessorId).length,
      range: taskDateRange(schedules),
    };
  }, [tasks, schedules, weekendWork]);

  useEffect(() => {
    window.localStorage.setItem("wbs-timeline-scale", String(scale));
    window.localStorage.setItem("wbs-weekend-work", String(weekendWork));
    window.localStorage.setItem("wbs-summary-unit", summaryUnit);
    window.localStorage.setItem("wbs-summary-template", summaryTemplate);
    window.localStorage.setItem("wbs-show-dependencies", String(showDependencies));
    window.localStorage.setItem("wbs-show-milestones", String(showMilestones));
  }, [scale, weekendWork, summaryUnit, summaryTemplate, showDependencies, showMilestones]);

  useEffect(() => {
    if (!workspace?.needsConfiguration) return;
    const frame = requestAnimationFrame(() => setDataSourceOpen(true));
    return () => cancelAnimationFrame(frame);
  }, [workspace?.needsConfiguration]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key.toLowerCase() === "n" && !typing && !event.metaKey && !event.ctrlKey && workspace && !workspace.needsConfiguration) {
        event.preventDefault();
        setTaskEditor({ open: true, task: null, parentTask: null });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [workspace]);

  const openSchedule = (task: Task, date?: string, endDate?: string) => {
    setSelectedTaskId(task.id);
    const range = normalizeRange(date ?? todayISO, endDate ?? date ?? todayISO, weekendWork);
    setScheduleEditor({ open: true, schedule: null, task, initialDate: range.startDate, initialEndDate: range.endDate, initialKind: "planned" });
  };

  const openMilestone = (task: Task) => {
    const count = schedules.filter((schedule) => schedule.taskId === task.id && schedule.kind === "milestone").length;
    const date = todayISO;
    setSelectedTaskId(task.id);
    setScheduleEditor({
      open: true,
      schedule: null,
      task,
      initialDate: date,
      initialEndDate: date,
      initialKind: "milestone",
      initialTitle: `${task.title} · 里程碑${count ? ` ${count + 1}` : ""}`,
    });
  };

  const toggleTaskVisibility = (task: Task) => {
    setHiddenTaskIds((current) => [...new Set([...current, task.id])]);
    if (selectedTaskId === task.id) setSelectedTaskId(null);
    toast(`已隐藏“${task.title}”${tasks.some((item) => item.parentId === task.id) ? "及其下级" : ""}`, {
      action: { label: "撤销", onClick: () => setHiddenTaskIds((current) => current.filter((id) => id !== task.id)) },
    });
  };

  const restoreTask = (taskId: string) => {
    setHiddenTaskIds((current) => current.filter((id) => id !== taskId));
  };

  const changeDependency = async (successorId: string, predecessorId: string | null) => {
    const successor = tasks.find((task) => task.id === successorId);
    const predecessor = tasks.find((task) => task.id === predecessorId);
    if (!successor || (predecessorId && !predecessor)) return;
    try {
      await updateTask(successorId, { predecessorId });
      toast.success(predecessorId ? "依赖关系已更新" : "已移除前置依赖", {
        description: predecessor ? `${predecessor.title} → ${successor.title}` : successor.title,
      });
    } catch (cause) {
      showError(cause);
      throw cause;
    }
  };

  const changeScale = (next: number) => setScale(Math.min(2, Math.max(0.5, Math.round(next * 10) / 10)));

  const saveTask = async (values: TaskInput) => {
    try {
      if (taskEditor.task) {
        await updateTask(taskEditor.task.id, values);
        toast.success("任务已更新");
      } else {
        await createTask(values);
        toast.success("任务已添加");
      }
      setTaskEditor({ open: false, task: null, parentTask: null });
    } catch (cause) {
      showError(cause);
    }
  };

  const confirmDeleteTask = async (task: Task) => {
    if (!window.confirm(`删除“${task.title}”？其子任务和关联日程也会一并删除。`)) return;
    try {
      const deleted = await deleteTask(task.id);
      setTaskEditor({ open: false, task: null, parentTask: null });
      setSelectedTaskId(null);
      toast.success(`已删除 ${deleted} 个任务及其日程`);
    } catch (cause) {
      showError(cause);
    }
  };

  const changeSchedule = async (id: string, startDate: string, endDate: string) => {
    const current = schedules.find((schedule) => schedule.id === id);
    try {
      await updateSchedule(id, { startDate, endDate });
      if (!current) return;
      const task = tasks.find((item) => item.id === current.taskId);
      if (!task) return;
      const nextSchedules = schedules.map((schedule) => schedule.id === id ? { ...schedule, startDate, endDate } : schedule);
      const issue = dependencyIssue(task, tasks, nextSchedules, weekendWork);
      if (issue) {
        toast.warning("检测到前置依赖冲突", {
          description: `“${task.title}”应不早于 ${issue.expectedStart} 开始，日期已保留，请确认调整。`,
        });
      }
    } catch (cause) {
      showError(cause);
    }
  };

  const saveSchedule = async (values: ScheduleInput) => {
    try {
      if (scheduleEditor.schedule) {
        await updateSchedule(scheduleEditor.schedule.id, values);
        toast.success("日程已更新");
      } else {
        await createSchedule(values);
        toast.success("日程已添加");
      }
      setScheduleEditor((current) => ({ ...current, open: false }));
    } catch (cause) {
      showError(cause);
    }
  };

  const removeSchedule = async () => {
    const schedule = scheduleEditor.schedule;
    if (!schedule || !window.confirm(`删除日程“${schedule.title}”？`)) return;
    try {
      await deleteSchedule(schedule.id);
      setScheduleEditor((current) => ({ ...current, open: false }));
      toast.success("日程已删除");
    } catch (cause) {
      showError(cause);
    }
  };

  const applyMapping = async (mapping: FieldMapping) => {
    try {
      await saveMapping(mapping);
      toast.success("字段映射已保存，已读取多维表格");
    } catch (cause) {
      showError(cause);
      throw cause;
    }
  };

  const restoreDemo = async () => {
    try {
      await resetDemo();
      setDataSourceOpen(false);
      toast.success("已恢复内置演示项目");
    } catch (cause) {
      showError(cause);
    }
  };

  const refreshWorkspace = async () => {
    await refresh();
  };

  if (isLoading) {
    return (
      <main className="loading-screen">
        <div className="brand-mark large"><span /><span /><span /></div>
        <Loader2 className="animate-spin" size={22} />
        <p>正在连接项目数据源…</p>
      </main>
    );
  }

  if (!workspace) {
    return (
      <main className="loading-screen">
        <Cloud size={30} />
        <h1>暂时无法连接数据源</h1>
        <p>{error || "请稍后重试"}</p>
        <Button onClick={() => window.location.reload()}><RotateCcw size={16} />重新连接</Button>
      </main>
    );
  }

  if (workspace.needsConfiguration) {
    return (
      <main className="setup-screen">
        <div className="setup-card">
          <div className="brand-mark large"><span /><span /><span /></div>
          <span className="runtime-badge is-feishu"><Database size={14} />飞书数据表视图</span>
          <h1>先连接任务与日程</h1>
          <p>选择当前 Base 中的两张数据表并映射字段。配置只保存在当前浏览器，不会修改表结构。</p>
          <Button className="primary-button" onClick={() => setDataSourceOpen(true)}><TableProperties size={16} />配置数据源</Button>
          <small>{workspace.configurationIssues[0] ?? "完成映射后即可使用 WBS 时间轴"}</small>
        </div>
        <DataSourcePanel open={dataSourceOpen} workspace={workspace} pending={pending > 0} error={error} onOpenChange={setDataSourceOpen} onSave={applyMapping} onReset={restoreDemo} onRefresh={refreshWorkspace} />
      </main>
    );
  }

  return (
    <main className={`app-shell ${focusMode ? "is-focus" : ""}`}>
      <header className="app-header">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true"><span /><span /><span /></div>
          <div className="brand-name"><strong>序</strong><span>WBS STUDIO</span></div>
        </div>
        <div className="project-identity">
          <span className="project-label">{workspace.mode === "feishu" ? "飞书多维表格" : "浏览器演示项目"}</span>
          <h1>{workspace.projectName}</h1>
        </div>
        <div className="header-actions">
          <span className={`runtime-badge is-${workspace.mode}`} title={workspace.sourceLabel}><Database size={13} />{workspace.mode === "feishu" ? "飞书数据" : "演示模式"}</span>
          <span className="save-state" role="status">
            {syncing ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {syncing ? "正在同步" : workspace.mode === "feishu" ? "飞书已保存" : "演示已保存"}
          </span>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="header-button view-options-button" aria-label="视图显隐设置" title="工具栏、责任人与任务显隐"><Columns3 size={16} /><span>视图</span></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="view-options-popover">
              <div className="display-popover-heading"><strong>视图显隐</strong><small>仅影响当前浏览器</small></div>
              <div className="display-toggle-row"><label htmlFor="show-stats"><span>项目进度概况</span><small>完成度、任务与风险统计</small></label><Switch id="show-stats" checked={showStats} onCheckedChange={setShowStats} /></div>
              <div className="display-toggle-row"><label htmlFor="show-search"><span>搜索与筛选</span><small>独立工具栏，可随时收起</small></label><Switch id="show-search" checked={showSearch} onCheckedChange={setShowSearch} /></div>
              <div className="display-toggle-row"><label htmlFor="show-timeline-tools"><span>时间轴工具</span><small>日／周、缩放、排期与显示设置</small></label><Switch id="show-timeline-tools" checked={showTimelineTools} onCheckedChange={setShowTimelineTools} /></div>
              <div className="display-toggle-row"><label htmlFor="show-owners"><span>责任人列</span><small>关闭后仅保留任务名称</small></label><Switch id="show-owners" checked={showOwners} onCheckedChange={setShowOwners} /></div>
              <div className="display-toggle-row"><label htmlFor="dependency-edit-mode"><span>依赖连接点</span><small>显示日程四向小点，拖动或依次点击连线</small></label><Switch id="dependency-edit-mode" checked={dependencyEditing} onCheckedChange={setDependencyEditing} /></div>
              <button type="button" className="reset-layout-button" onClick={() => timelineRef.current?.resetLayout()}>恢复栏宽、行高与时间轴高度</button>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className={`header-button hidden-tasks-button ${hiddenTasks.length ? "has-hidden" : ""}`} aria-label={`已隐藏任务 ${hiddenTasks.length} 项`} title="查看并恢复隐藏任务"><EyeOff size={16} />{hiddenTasks.length > 0 && <b>{hiddenTasks.length}</b>}</Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="hidden-tasks-popover">
              <div className="display-popover-heading"><strong>隐藏的任务</strong><span>{hiddenTasks.length} 项</span></div>
              {hiddenTasks.length ? (
                <>
                  <div className="hidden-task-list">
                    {hiddenTasks.map((task) => <button type="button" key={task.id} onClick={() => restoreTask(task.id)}><Eye size={14} /><span>{task.title}</span><small>显示</small></button>)}
                  </div>
                  <button type="button" className="reset-layout-button" onClick={() => setHiddenTaskIds([])}>全部显示</button>
                </>
              ) : <p className="hidden-task-empty">点击任务名称旁的小眼睛即可隐藏；隐藏父任务会同时收起其下级。</p>}
            </PopoverContent>
          </Popover>
          <Button variant="outline" className="header-refresh focus-mode-button" onClick={() => setFocusMode((current) => !current)} aria-label={focusMode ? "退出专注视图" : "进入专注视图"} title={focusMode ? "退出专注视图" : "专注视图：收起概况与工具栏"} aria-pressed={focusMode}>{focusMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</Button>
          <Button variant="outline" className="header-button data-source-button" onClick={() => setDataSourceOpen(true)} aria-label="数据源" title="数据源"><TableProperties size={16} /><span>数据源</span></Button>
          <Button variant="outline" className="header-refresh" onClick={() => void refreshWorkspace()} disabled={syncing} aria-label="重新读取数据源" title="重新读取数据源"><RotateCcw size={16} /></Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" className="header-button export-button" aria-label="导出" title="导出"><Download size={16} /><span>导出</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => exportCSV(tasks, schedules)}><FileSpreadsheet size={16} />导出日程 CSV</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportJSON(tasks, schedules)}><FileJson size={16} />备份完整 JSON</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button className="primary-button header-button" onClick={() => setTaskEditor({ open: true, task: null, parentTask: null })} aria-label="新建任务" title="新建任务（N）"><Plus size={17} /><span>新建任务</span><kbd>N</kbd></Button>
        </div>
      </header>

      {error && <div className="source-error-banner" role="alert"><TriangleAlert size={15} /><span>{error}</span><button onClick={() => void refreshWorkspace()}>重试</button></div>}

      {showStats && !focusMode && <section className="project-stats" aria-label="项目概况">
        <div className="overall-stat"><strong>{stats.overall}<sup>%</sup></strong><span>总体完成度</span><div className="overall-progress"><i style={{ width: `${stats.overall}%` }} /></div></div>
        <div className="stat-item"><strong>{stats.leafCount}</strong><span>执行任务</span><small>{stats.done} 项已完成</small></div>
        <div className="stat-item"><strong>{stats.scheduleCount}</strong><span>日程片段</span><small>{stats.dependencyCount} 条前置依赖</small></div>
        <div className={`stat-item ${stats.risks ? "has-risk" : ""}`}><strong>{String(stats.risks).padStart(2, "0")}</strong><span>风险事项</span><small>{stats.risks ? "需要优先关注" : "当前无风险"}</small></div>
        <div className="project-period"><CalendarDays size={18} /><div><span>项目周期</span><strong>{stats.range ? `${stats.range.start} — ${stats.range.end}` : "尚未安排"}</strong></div></div>
      </section>}

      {showSearch && !focusMode && <section className="workspace-toolbar search-toolbar" aria-label="搜索与筛选工具栏">
        <div className="search-filter-group">
          <div className="search-box"><Search size={16} /><Input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索任务、编码或负责人" aria-label="搜索任务" /><kbd>/</kbd></div>
          <div className="filter-box"><Filter size={15} /><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="按状态筛选"><option value="all">全部状态</option>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        </div>
        <span className="visible-count">显示 {visibleTasks.length} / {tasks.length} 项</span>
      </section>}

      {showTimelineTools && !focusMode && <section className="timeline-commandbar" aria-label="时间轴工具栏">
        <div className="timeline-controls">
          <div className="date-navigation">
            <button className="icon-button" onClick={() => timelineRef.current?.scrollByPage(-1)} aria-label="向前浏览时间轴"><ChevronLeft size={18} /></button>
            <Button variant="outline" className="today-button" onClick={() => timelineRef.current?.scrollToDate(todayISO)}>今天</Button>
            <button className="icon-button" onClick={() => timelineRef.current?.scrollByPage(1)} aria-label="向后浏览时间轴"><ChevronRight size={18} /></button>
          </div>
          <div className="zoom-switch" aria-label="时间轴粒度">
            <button className={zoom === "day" ? "active" : ""} onClick={() => setZoom("day")} aria-pressed={zoom === "day"}>日</button>
            <button className={zoom === "week" ? "active" : ""} onClick={() => setZoom("week")} aria-pressed={zoom === "week"}>周</button>
          </div>
          <Button variant="outline" className={`dependency-edit-button ${dependencyEditing ? "is-active" : ""}`} onClick={() => setDependencyEditing((current) => !current)} aria-pressed={dependencyEditing} aria-label="编辑依赖连线" title="显示四向连接点，拖动或依次点击建立依赖"><Link2 size={16} /><span>连线</span></Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="display-popover-trigger" aria-label="汇总与连线设置" title="汇总标签、统计单位、依赖线与里程碑栏"><SlidersHorizontal size={17} /><span>设置</span></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="timeline-display-popover">
              <div className="display-popover-heading"><strong>时间轴显示</strong><button type="button" onClick={() => setSummaryTemplate("{name} · {progress}% · {duration}")}>恢复默认标签</button></div>
              <div className="display-field">
                <label htmlFor="summary-template">父级汇总条内标签</label>
                <Input id="summary-template" value={summaryTemplate} maxLength={160} onChange={(event) => setSummaryTemplate(event.target.value)} placeholder="{name} · {progress}% · {duration}" />
                <p>可用字段：{"{name} {progress} {count} {duration} {start} {end}"}</p>
              </div>
              <div className="display-field">
                <span className="display-field-label">汇总工期单位</span>
                <div className="summary-unit-switch" aria-label="汇总工期单位">
                  <button type="button" className={summaryUnit === "day" ? "active" : ""} aria-pressed={summaryUnit === "day"} onClick={() => setSummaryUnit("day")}>按天</button>
                  <button type="button" className={summaryUnit === "week" ? "active" : ""} aria-pressed={summaryUnit === "week"} onClick={() => setSummaryUnit("week")}>按周</button>
                </div>
                <p>{weekendWork ? "按 7 天一周换算自然工期。" : "按 5 个工作日一周换算工作工期。"}</p>
              </div>
              <div className="display-toggle-row"><label htmlFor="show-dependencies"><span>显示依赖连线</span><small>连接前置结束与后续开始</small></label><Switch id="show-dependencies" checked={showDependencies} onCheckedChange={setShowDependencies} /></div>
              <div className="display-toggle-row"><label htmlFor="show-milestones"><span>独立里程碑栏</span><small>集中显示当前筛选的里程碑</small></label><Switch id="show-milestones" checked={showMilestones} onCheckedChange={setShowMilestones} /></div>
            </PopoverContent>
          </Popover>
        </div>
        <div className="display-settings" aria-label="日程显示设置">
          <label className="weekend-setting" htmlFor="weekend-work"><Switch id="weekend-work" checked={weekendWork} onCheckedChange={setWeekendWork} /><span>周末加班</span><small>{weekendWork ? "7 天排期" : "跳过周末"}</small></label>
          <div className="scale-control">
            <button className="icon-button" onClick={() => changeScale(scale - 0.1)} disabled={scale <= 0.5} aria-label="缩小日程渲染区域"><ZoomOut size={17} /></button>
            <input type="range" min="0.5" max="2" step="0.1" value={scale} onChange={(event) => changeScale(Number(event.target.value))} aria-label="日程区域整体缩放" aria-valuetext={`${Math.round(scale * 100)}%`} />
            <button className="scale-value" onClick={() => changeScale(1)} title="重置为 100%">{Math.round(scale * 100)}%</button>
            <button className="icon-button" onClick={() => changeScale(scale + 0.1)} disabled={scale >= 2} aria-label="放大日程渲染区域"><ZoomIn size={17} /></button>
          </div>
        </div>
      </section>}

      <div className="workspace-hint">
        <div className="timeline-legend" aria-label="日程图例">
          <span><i className="legend-plan" />计划</span><span><i className="legend-actual" />实际</span><span><i className="legend-milestone" />里程碑</span><span className="legend-dependency-item"><i className="legend-dependency" />依赖</span>
        </div>
        <span className="gesture-hint"><i className="hint-drag" />拖动改期 · 两端调整工期</span>
        <span className="creation-hint">{dependencyEditing ? "拖动四向小点连线 · 拖动依赖端点改接 · 双击连线移除" : "单击空白添加 · 拖动空白框选日期"}</span>
        {issues.size > 0 && <button className="dependency-alert" onClick={() => {
          const task = tasks.find((item) => issues.has(item.id));
          if (task) setTaskEditor({ open: true, task, parentTask: null });
        }}><TriangleAlert size={13} />{issues.size} 项依赖冲突</button>}
      </div>

      <TimelineWorkspace
        ref={timelineRef}
        visibleTasks={visibleTasks}
        allTasks={tasks}
        milestoneTasks={milestoneTasks}
        schedules={schedules}
        zoom={zoom}
        scale={scale}
        weekendWork={weekendWork}
        summaryUnit={summaryUnit}
        summaryTemplate={summaryTemplate}
        showDependencies={showDependencies}
        showMilestones={showMilestones}
        showOwners={showOwners}
        dependencyEditing={dependencyEditing}
        hiddenCount={hiddenTasks.length}
        selectedTaskId={selectedTaskId}
        onSelectTask={setSelectedTaskId}
        onToggleExpand={(task) => void updateTask(task.id, { expanded: !task.expanded }).catch(showError)}
        onEditTask={(task) => setTaskEditor({ open: true, task, parentTask: null })}
        onAddChild={(task) => setTaskEditor({ open: true, task: null, parentTask: task })}
        onDeleteTask={(task) => void confirmDeleteTask(task)}
        onToggleVisibility={toggleTaskVisibility}
        onRestoreHidden={() => setHiddenTaskIds([])}
        onAddSchedule={openSchedule}
        onAddMilestone={openMilestone}
        onDependencyChange={changeDependency}
        onDependencyError={(message) => toast.error(message)}
        onEditSchedule={(schedule) => {
          const task = tasks.find((item) => item.id === schedule.taskId) ?? null;
          setScheduleEditor({ open: true, schedule, task, initialDate: schedule.startDate, initialEndDate: schedule.endDate });
        }}
        onScheduleChange={(id, startDate, endDate) => void changeSchedule(id, startDate, endDate)}
      />

      <TaskEditor
        key={`${taskEditor.open}-${taskEditor.task?.id ?? "new"}-${taskEditor.parentTask?.id ?? "root"}`}
        open={taskEditor.open}
        task={taskEditor.task}
        allTasks={tasks}
        schedules={schedules}
        weekendWork={weekendWork}
        parentTask={taskEditor.parentTask}
        pending={pending > 0}
        onOpenChange={(open) => setTaskEditor((current) => ({ ...current, open }))}
        onSave={(values) => void saveTask(values)}
        onDelete={taskEditor.task ? () => void confirmDeleteTask(taskEditor.task!) : undefined}
      />
      <ScheduleEditor
        key={`${scheduleEditor.open}-${scheduleEditor.schedule?.id ?? "new"}-${scheduleEditor.task?.id ?? "none"}-${scheduleEditor.initialDate}-${scheduleEditor.initialEndDate}-${scheduleEditor.initialKind ?? "planned"}`}
        open={scheduleEditor.open}
        schedule={scheduleEditor.schedule}
        task={scheduleEditor.task}
        initialDate={scheduleEditor.initialDate}
        initialEndDate={scheduleEditor.initialEndDate}
        initialKind={scheduleEditor.initialKind}
        initialTitle={scheduleEditor.initialTitle}
        weekendWork={weekendWork}
        pending={pending > 0}
        onOpenChange={(open) => setScheduleEditor((current) => ({ ...current, open }))}
        onSave={(values) => void saveSchedule(values)}
        onDelete={scheduleEditor.schedule ? () => void removeSchedule() : undefined}
      />
      <DataSourcePanel
        open={dataSourceOpen}
        workspace={workspace}
        pending={pending > 0}
        error={error}
        onOpenChange={setDataSourceOpen}
        onSave={applyMapping}
        onReset={restoreDemo}
        onRefresh={refreshWorkspace}
      />
    </main>
  );
}
