import { zhCN } from "date-fns/locale";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Eye,
  EyeOff,
  GripHorizontal,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DAY_COLUMNS,
  TIMELINE_END,
  TIMELINE_START,
  WEEK_COLUMNS,
  adjustToWorkingDay,
  dateForPosition,
  endDateForPosition,
  format,
  formatShortDate,
  isSameDay,
  isWeekend,
  normalizeRange,
  positionForDate,
  shiftForTimeline,
  toISODate,
  unitWidthFor,
  widthForRange,
  workingDaysBetween,
  type TimelineZoom,
} from "@/lib/date";
import {
  scheduleLanes,
  schedulesForTaskTree,
  createsDependencyCycle,
  dependencyIssues,
  taskDateRange,
  type Schedule,
  type Task,
  type VisibleTask,
} from "@/lib/wbs";

export interface TimelineHandle {
  scrollToDate: (date: string) => void;
  scrollByPage: (direction: -1 | 1) => void;
  resetLayout: () => void;
}

interface TimelineWorkspaceProps {
  visibleTasks: VisibleTask[];
  allTasks: Task[];
  milestoneTasks: Task[];
  schedules: Schedule[];
  zoom: TimelineZoom;
  scale: number;
  weekendWork: boolean;
  summaryUnit: "day" | "week";
  summaryTemplate: string;
  showDependencies: boolean;
  showMilestones: boolean;
  showOwners: boolean;
  dependencyEditing: boolean;
  hiddenCount: number;
  selectedTaskId: string | null;
  onSelectTask: (id: string) => void;
  onToggleExpand: (task: Task) => void;
  onEditTask: (task: Task) => void;
  onAddChild: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
  onToggleVisibility: (task: Task) => void;
  onRestoreHidden: () => void;
  onAddSchedule: (task: Task, startDate?: string, endDate?: string) => void;
  onAddMilestone: (task: Task) => void;
  onDependencyChange: (successorId: string, predecessorId: string | null) => Promise<void>;
  onDependencyError: (message: string) => void;
  onEditSchedule: (schedule: Schedule) => void;
  onScheduleChange: (id: string, startDate: string, endDate: string) => void;
}

interface ScheduleBarProps {
  schedule: Schedule;
  zoom: TimelineZoom;
  scale: number;
  weekendWork: boolean;
  top: number;
  onOpen: () => void;
  onPreview: (id: string, startDate: string, endDate: string) => void;
  onChange: (id: string, startDate: string, endDate: string) => void;
  dependencyEditing: boolean;
  onConnectionPointer: (event: React.PointerEvent<HTMLElement>, schedule: Schedule) => void;
  onConnectionClick: (schedule: Schedule) => void;
}

function fittedFontSize(title: string, width: number) {
  const units = Array.from(title).reduce((sum, character) => {
    if (/^[\u2e80-\u9fff\uff00-\uffef]$/.test(character)) return sum + 1;
    if (/\s/.test(character)) return sum + 0.34;
    if (/[A-Z0-9]/.test(character)) return sum + 0.68;
    return sum + 0.56;
  }, 0);
  const available = Math.max(0, width - 22);
  return Math.max(10, Math.min(13, available / Math.max(1, units)));
}

function formatSummaryDuration(
  start: string,
  end: string,
  weekendWork: boolean,
  unit: "day" | "week",
) {
  const days = workingDaysBetween(start, end, weekendWork);
  if (unit === "day") return `${days} ${weekendWork ? "天" : "工作日"}`;
  const weeks = Number((days / (weekendWork ? 7 : 5)).toFixed(1));
  return `${weeks} 周`;
}

function formatSummaryLabel(
  template: string,
  task: Task,
  range: { start: string; end: string },
  scheduleCount: number,
  weekendWork: boolean,
  unit: "day" | "week",
) {
  const values: Record<string, string | number> = {
    name: task.title,
    progress: task.progress,
    count: scheduleCount,
    duration: formatSummaryDuration(range.start, range.end, weekendWork, unit),
    start: formatShortDate(range.start),
    end: formatShortDate(range.end),
  };
  const source = template.trim() || "{name} · {progress}% · {duration}";
  return source.replace(/\{(name|progress|count|duration|start|end)\}/g, (token, key: string) =>
    String(values[key] ?? token),
  );
}

function ScheduleBar({
  schedule,
  zoom,
  scale,
  weekendWork,
  top,
  onOpen,
  onPreview,
  onChange,
  dependencyEditing,
  onConnectionPointer,
  onConnectionClick,
}: ScheduleBarProps) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    mode: string;
    originalStart: string;
    originalEnd: string;
    nextStart: string;
    nextEnd: string;
    changed: boolean;
  } | null>(null);
  const milestone = schedule.kind === "milestone";
  const unitWidth = unitWidthFor(zoom, scale);
  const left = positionForDate(schedule.startDate, zoom, scale) + (milestone ? unitWidth / 2 : 0);
  const width = widthForRange(schedule.startDate, schedule.endDate, zoom, scale);

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const mode = milestone
      ? "move"
      : (event.target as HTMLElement).closest("[data-drag-mode]")?.getAttribute("data-drag-mode") ?? "move";
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      mode,
      originalStart: schedule.startDate,
      originalEnd: schedule.endDate,
      nextStart: schedule.startDate,
      nextEnd: schedule.endDate,
      changed: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    const units = Math.round((event.clientX - current.startX) / unitWidth);
    let start = current.originalStart;
    let end = current.originalEnd;
    if (current.mode === "move") {
      start = shiftForTimeline(current.originalStart, units, zoom, weekendWork);
      end = milestone
        ? start
        : shiftForTimeline(current.originalEnd, units, zoom, weekendWork);
    } else if (current.mode === "start") {
      start = shiftForTimeline(current.originalStart, units, zoom, weekendWork);
      if (start > end) start = end;
    } else {
      end = shiftForTimeline(current.originalEnd, units, zoom, weekendWork);
      if (end < start) end = start;
    }
    current.changed = current.changed || start !== current.originalStart || end !== current.originalEnd;
    current.nextStart = start;
    current.nextEnd = end;
    onPreview(schedule.id, start, end);
  };

  const pointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    drag.current = null;
    setDragging(false);
    if (current.changed) onChange(schedule.id, current.nextStart, current.nextEnd);
    else onOpen();
  };

  const pointerCancel = () => {
    const current = drag.current;
    if (!current) return;
    onPreview(schedule.id, current.originalStart, current.originalEnd);
    drag.current = null;
    setDragging(false);
  };

  const keyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen();
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const units = event.key === "ArrowLeft" ? -1 : 1;
    if (event.shiftKey && !milestone) {
      const nextEnd = shiftForTimeline(schedule.endDate, units, zoom, weekendWork);
      onChange(schedule.id, schedule.startDate, nextEnd < schedule.startDate ? schedule.startDate : nextEnd);
    } else {
      const start = shiftForTimeline(schedule.startDate, units, zoom, weekendWork);
      onChange(schedule.id, start, milestone ? start : shiftForTimeline(schedule.endDate, units, zoom, weekendWork));
    }
  };

  const sharedProps = {
    role: "button",
    tabIndex: 0,
    onPointerDown: pointerDown,
    onPointerMove: pointerMove,
    onPointerUp: pointerUp,
    onPointerCancel: pointerCancel,
    onKeyDown: keyDown,
    "data-schedule-id": schedule.id,
    "data-connection-task-id": schedule.taskId,
  };

  const connectionHandles = (["top", "right", "bottom", "left"] as const).map((side) => (
    <span
      key={side}
      role="button"
      tabIndex={dependencyEditing ? 0 : -1}
      className={`connection-handle is-${side}`}
      data-connection-handle
      data-connection-task-id={schedule.taskId}
      data-connection-schedule-id={schedule.id}
      aria-label={`从${schedule.title}建立完成—开始依赖`}
      title={`${schedule.title} · 拖出或点击后选择另一任务`}
      onPointerDown={(event) => onConnectionPointer(event, schedule)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        onConnectionClick(schedule);
      }}
    />
  ));

  if (milestone) {
    return (
      <div
        {...sharedProps}
        className={`milestone-schedule color-${schedule.color} ${dragging ? "is-dragging" : ""}`}
        style={{ left, top }}
        aria-label={`里程碑${schedule.title}，${schedule.startDate}。方向键移动，回车编辑。`}
        title={`${schedule.title}\n里程碑 · ${schedule.startDate}`}
      >
        <span className="milestone-diamond" />
        <span className="milestone-label" style={{ fontSize: Math.max(9, Math.min(12, 9 + scale * 2)) }}>
          {schedule.title}
        </span>
        {connectionHandles}
      </div>
    );
  }

  return (
    <div
      {...sharedProps}
      className={`schedule-bar color-${schedule.color} kind-${schedule.kind} ${dragging ? "is-dragging" : ""}`}
      style={{ left, width, top }}
      aria-label={`${schedule.title}，${schedule.startDate}至${schedule.endDate}。方向键移动，Shift加方向键调整结束日期。`}
      title={`${schedule.title}\n${schedule.startDate} → ${schedule.endDate}`}
    >
      <span className="schedule-bar-title" style={{ fontSize: fittedFontSize(schedule.title, width) }}>
        {schedule.title}
      </span>
      <span className="resize-handle resize-start" data-drag-mode="start" aria-hidden="true" />
      <span className="resize-handle resize-end" data-drag-mode="end" aria-hidden="true" />
      {connectionHandles}
    </div>
  );
}

interface CreationPreview {
  taskId: string;
  startDate: string;
  endDate: string;
}

interface ConnectionDraft {
  mode: "new" | "replace-successor" | "replace-predecessor";
  fixedTaskId: string;
  originScheduleId: string;
  originalSuccessorId?: string;
  anchor: { x: number; y: number };
  pointer: { x: number; y: number };
  pointerId: number;
  startClient: { x: number; y: number };
  moved: boolean;
  awaiting: boolean;
  targetTaskId: string | null;
}

interface ResizeSession {
  kind: "pane" | "owner" | "row" | "workspace";
  pointerId: number;
  startX: number;
  startY: number;
  initial: number;
  taskId?: string;
}

function readStored<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export const TimelineWorkspace = forwardRef<TimelineHandle, TimelineWorkspaceProps>(function TimelineWorkspace(props, ref) {
  const {
    visibleTasks,
    allTasks,
    milestoneTasks,
    schedules,
    zoom,
    scale,
    weekendWork,
    summaryUnit,
    summaryTemplate,
    showDependencies,
    showMilestones,
    showOwners,
    dependencyEditing,
    hiddenCount,
    selectedTaskId,
    onSelectTask,
    onToggleExpand,
    onEditTask,
    onAddChild,
    onDeleteTask,
    onToggleVisibility,
    onRestoreHidden,
    onAddSchedule,
    onAddMilestone,
    onDependencyChange,
    onDependencyError,
    onEditSchedule,
    onScheduleChange,
  } = props;
  const headerRef = useRef<HTMLDivElement>(null);
  const milestoneLaneRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const leftBodyRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const connectionRef = useRef<ConnectionDraft | null>(null);
  const connectionListenersRef = useRef<(() => void) | null>(null);
  const resizeRef = useRef<ResizeSession | null>(null);
  const [connectionDraft, setConnectionDraft] = useState<ConnectionDraft | null>(null);
  const [activeResize, setActiveResize] = useState<ResizeSession["kind"] | null>(null);
  const [taskPaneWidth, setTaskPaneWidth] = useState(() => readStored("wbs-task-pane-width-v1", 280));
  const [ownerWidth, setOwnerWidth] = useState(() => readStored("wbs-owner-column-width-v1", 96));
  const [rowHeights, setRowHeights] = useState<Record<string, number>>(() => readStored("wbs-custom-row-heights-v1", {}));
  const [workspaceHeight, setWorkspaceHeight] = useState<number | null>(() => readStored<number | null>("wbs-workspace-height-v1", null));
  const initialized = useRef(false);
  const previousZoom = useRef(zoom);
  const previousScale = useRef(scale);
  const creation = useRef<{
    pointerId: number;
    taskId: string;
    startX: number;
    startY: number;
    startPosition: number;
    startDate: string;
    endDate: string;
    dragging: boolean;
  } | null>(null);
  const [previews, setPreviews] = useState<Record<string, { startDate: string; endDate: string }>>({});
  const [creationPreview, setCreationPreview] = useState<CreationPreview | null>(null);
  const [timelineViewport, setTimelineViewport] = useState({ left: 0, width: 0 });
  const columns = zoom === "day" ? DAY_COLUMNS : WEEK_COLUMNS;
  const unitWidth = unitWidthFor(zoom, scale);
  const totalWidth = columns.length * unitWidth;
  const today = new Date();
  const todayISO = toISODate(today);

  const effectiveSchedules = useMemo(
    () => schedules.map((schedule) => ({ ...schedule, ...(previews[schedule.id] ?? {}) })),
    [schedules, previews],
  );

  const rowModels = useMemo(() => visibleTasks.map(({ task, depth, hasChildren }) => {
    const ownSchedules = effectiveSchedules.filter((schedule) => schedule.taskId === task.id);
    const layout = scheduleLanes(ownSchedules);
    const treeSchedules = hasChildren
      ? schedulesForTaskTree(allTasks, effectiveSchedules, task.id)
      : [];
    const summaryRange = taskDateRange(treeSchedules);
    const summaryOffset = summaryRange ? 36 : 0;
    return {
      task,
      depth,
      hasChildren,
      ownSchedules,
      treeSchedules,
      layout,
      summaryRange,
      summaryOffset,
      height: Math.max(58, summaryOffset + layout.count * 44 + 14, rowHeights[task.id] ?? 0),
    };
  }), [visibleTasks, effectiveSchedules, allTasks, rowHeights]);

  const totalHeight = rowModels.reduce((sum, row) => sum + row.height, 0);
  const milestoneItems = useMemo(() => {
    const taskIds = new Set(milestoneTasks.map((task) => task.id));
    const taskById = new Map(allTasks.map((task) => [task.id, task]));
    const laneRights: number[] = [];
    return effectiveSchedules
      .filter((schedule) => schedule.kind === "milestone" && taskIds.has(schedule.taskId))
      .sort((a, b) => a.startDate === b.startDate ? a.id.localeCompare(b.id) : a.startDate.localeCompare(b.startDate))
      .flatMap((schedule) => {
        const task = taskById.get(schedule.taskId);
        if (!task) return [];
        const left = positionForDate(schedule.startDate, zoom, scale) + unitWidth / 2;
        const titleUnits = Array.from(schedule.title).reduce((sum, character) =>
          sum + (/^[\u2e80-\u9fff\uff00-\uffef]$/.test(character) ? 10 : 6), 0);
        const labelWidth = Math.min(220, Math.max(124, titleUnits + 66));
        let lane = laneRights.findIndex((right) => right + 14 <= left);
        if (lane === -1) lane = laneRights.length;
        laneRights[lane] = left + labelWidth;
        return [{ schedule, task, left, lane, labelWidth }];
      });
  }, [effectiveSchedules, milestoneTasks, allTasks, zoom, scale, unitWidth]);
  const milestoneLaneCount = Math.max(1, ...milestoneItems.map((item) => item.lane + 1));
  const milestoneLaneHeight = showMilestones ? Math.max(54, milestoneLaneCount * 36 + 12) : 0;
  const issues = useMemo(
    () => dependencyIssues(allTasks, effectiveSchedules, weekendWork),
    [allTasks, effectiveSchedules, weekendWork],
  );
  const dependencyLinks = useMemo(() => {
    const rows = new Map<string, ((typeof rowModels)[number] & { top: number })>();
    let top = 0;
    for (const row of rowModels) {
      rows.set(row.task.id, { ...row, top });
      top += row.height;
    }
    const anchor = (schedule: Schedule, end: boolean) => {
      const row = rows.get(schedule.taskId);
      if (!row) return null;
      const lane = row.layout.lanes.get(schedule.id) ?? 0;
      const y = row.top + row.summaryOffset + lane * 44 + 24;
      const milestone = schedule.kind === "milestone";
      const start = positionForDate(schedule.startDate, zoom, scale);
      const x = milestone
        ? start + unitWidth / 2 + (end ? 8 : -8)
        : end
          ? start + widthForRange(schedule.startDate, schedule.endDate, zoom, scale) + 1
          : start - 1;
      return { x, y };
    };
    return rowModels.flatMap((row) => {
      if (!row.task.predecessorId) return [];
      const predecessor = allTasks.find((task) => task.id === row.task.predecessorId);
      if (!predecessor) return [];
      const predecessorSchedule = effectiveSchedules
        .filter((schedule) => schedule.taskId === predecessor.id)
        .reduce<Schedule | null>((latest, schedule) =>
          !latest || schedule.endDate > latest.endDate ? schedule : latest, null);
      const successorSchedule = row.ownSchedules.reduce<Schedule | null>((earliest, schedule) =>
        !earliest || schedule.startDate < earliest.startDate ? schedule : earliest, null);
      if (!predecessorSchedule || !successorSchedule) return [];
      const from = anchor(predecessorSchedule, true);
      const to = anchor(successorSchedule, false);
      if (!from || !to) return [];
      const forward = to.x >= from.x + 36;
      const bend = Math.max(18, Math.min(72, (to.x - from.x) / 2));
      const middleY = (from.y + to.y) / 2;
      const path = forward
        ? `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
        : `M ${from.x} ${from.y} H ${from.x + 18} V ${middleY} H ${to.x - 18} V ${to.y} H ${to.x}`;
      return [{
        id: `${predecessor.id}-${row.task.id}`,
        path,
        conflict: issues.has(row.task.id),
        predecessorTaskId: predecessor.id,
        successorTaskId: row.task.id,
        predecessorScheduleId: predecessorSchedule.id,
        successorScheduleId: successorSchedule.id,
        from,
        to,
        title: `${predecessor.title} ${predecessorSchedule.endDate} → ${row.task.title} ${successorSchedule.startDate}`,
      }];
    });
  }, [rowModels, allTasks, effectiveSchedules, issues, zoom, scale, unitWidth]);

  const offscreenIndicators = useMemo(() => {
    if (!timelineViewport.width) return [];
    const viewportRight = timelineViewport.left + timelineViewport.width;
    let rowTop = 0;
    return rowModels.flatMap((row) => {
      const top = rowTop;
      rowTop += row.height;
      const items = row.hasChildren ? row.treeSchedules : row.ownSchedules;
      const summaryVisible = row.hasChildren && items.some((schedule) =>
        positionForDate(schedule.startDate, zoom, scale) < viewportRight
        && positionForDate(schedule.endDate, zoom, scale) + unitWidth > timelineViewport.left,
      );
      if (summaryVisible) return [];
      const leftItems = items.filter((schedule) =>
        positionForDate(schedule.endDate, zoom, scale) + unitWidth < timelineViewport.left + 4,
      );
      const rightItems = items.filter((schedule) =>
        positionForDate(schedule.startDate, zoom, scale) > viewportRight - 4,
      );
      const indicators = [];
      if (leftItems.length) {
        indicators.push({
          id: `${row.task.id}-left`,
          task: row.task,
          side: "left" as const,
          count: leftItems.length,
          targetDate: leftItems[leftItems.length - 1].startDate,
          top: top + Math.max(7, (row.height - 44) / 2),
        });
      }
      if (rightItems.length) {
        indicators.push({
          id: `${row.task.id}-right`,
          task: row.task,
          side: "right" as const,
          count: rightItems.length,
          targetDate: rightItems[0].startDate,
          top: top + Math.max(7, (row.height - 44) / 2),
        });
      }
      return indicators;
    });
  }, [rowModels, timelineViewport, zoom, scale, unitWidth]);

  const groups = useMemo(() => {
    const build = (keyFor: (date: Date) => string, labelFor: (date: Date) => string) => {
      const result: { key: string; label: string; start: number; count: number }[] = [];
      columns.forEach((date, index) => {
        const key = keyFor(date);
        const last = result.at(-1);
        if (last?.key === key) last.count += 1;
        else result.push({ key, label: labelFor(date), start: index, count: 1 });
      });
      return result;
    };
    return {
      years: build((date) => format(date, "yyyy"), (date) => `${format(date, "yyyy")} 年`),
      months: build((date) => format(date, "yyyy-MM"), (date) => format(date, "M月")),
    };
  }, [columns]);

  function updateCalendarLabels(scrollLeft: number) {
    headerRef.current?.querySelectorAll<HTMLElement>("[data-calendar-group]").forEach((group) => {
      const start = Number(group.dataset.start ?? 0);
      const width = Number(group.dataset.width ?? 0);
      const label = group.firstElementChild as HTMLElement | null;
      if (!label) return;
      const reserved = group.classList.contains("year-group") ? 82 : 50;
      const offset = Math.min(Math.max(0, width - reserved), Math.max(0, scrollLeft - start + 10));
      label.style.transform = `translateX(${offset}px)`;
    });
    bodyRef.current?.querySelectorAll<HTMLElement>("[data-summary-task-id]").forEach((summary) => {
      const start = Number(summary.dataset.start ?? 0);
      const width = Number(summary.dataset.width ?? 0);
      const label = summary.querySelector<HTMLElement>(".summary-label");
      if (!label) return;
      const labelWidth = label.scrollWidth;
      const offset = Math.min(Math.max(0, width - labelWidth - 12), Math.max(0, scrollLeft - start + 6));
      label.style.transform = `translateX(${offset}px)`;
    });
  }

  useEffect(() => {
    window.localStorage.setItem("wbs-task-pane-width-v1", JSON.stringify(taskPaneWidth));
    window.localStorage.setItem("wbs-owner-column-width-v1", JSON.stringify(ownerWidth));
    window.localStorage.setItem("wbs-custom-row-heights-v1", JSON.stringify(rowHeights));
    window.localStorage.setItem("wbs-workspace-height-v1", JSON.stringify(workspaceHeight));
  }, [taskPaneWidth, ownerWidth, rowHeights, workspaceHeight]);

  useEffect(() => () => connectionListenersRef.current?.(), []);

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !connectionRef.current) return;
      connectionRef.current = null;
      setConnectionDraft(null);
      connectionListenersRef.current?.();
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);

  useImperativeHandle(ref, () => ({
    resetLayout() {
      setTaskPaneWidth(280);
      setOwnerWidth(96);
      setRowHeights({});
      setWorkspaceHeight(null);
    },
    scrollToDate(date) {
      const body = bodyRef.current;
      if (!body) return;
      const left = Math.max(0, positionForDate(date, zoom, scale) - body.clientWidth * 0.42);
      body.scrollTo({ left, behavior: "smooth" });
    },
    scrollByPage(direction) {
      const body = bodyRef.current;
      body?.scrollBy({ left: direction * body.clientWidth * 0.78, behavior: "smooth" });
    },
  }), [zoom, scale]);

  useEffect(() => {
    if (initialized.current || !bodyRef.current || !rowModels.length) return;
    initialized.current = true;
    const body = bodyRef.current;
    const left = Math.max(0, positionForDate(todayISO, zoom, scale) - body.clientWidth * 0.42);
    body.scrollLeft = left;
    if (headerRef.current) headerRef.current.scrollLeft = left;
    if (milestoneLaneRef.current) milestoneLaneRef.current.scrollLeft = left;
    setTimelineViewport({ left, width: body.clientWidth });
    updateCalendarLabels(left);
  }, [rowModels.length, todayISO, zoom, scale]);

  useEffect(() => {
    if (previousZoom.current === zoom) return;
    previousZoom.current = zoom;
    const frame = requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (!body) return;
      const left = Math.max(0, positionForDate(todayISO, zoom, scale) - body.clientWidth * 0.42);
      body.scrollLeft = left;
      if (headerRef.current) headerRef.current.scrollLeft = left;
    if (milestoneLaneRef.current) milestoneLaneRef.current.scrollLeft = left;
      updateCalendarLabels(left);
    });
    return () => cancelAnimationFrame(frame);
  }, [zoom, scale, todayISO]);

  useEffect(() => {
    if (previousScale.current === scale) return;
    const oldScale = previousScale.current;
    previousScale.current = scale;
    const frame = requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (!body) return;
      const anchor = dateForPosition(body.scrollLeft + body.clientWidth * 0.42, zoom, oldScale);
      const left = Math.max(0, positionForDate(anchor, zoom, scale) - body.clientWidth * 0.42);
      body.scrollLeft = left;
      if (headerRef.current) headerRef.current.scrollLeft = left;
    if (milestoneLaneRef.current) milestoneLaneRef.current.scrollLeft = left;
      updateCalendarLabels(left);
    });
    return () => cancelAnimationFrame(frame);
  }, [scale, zoom]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const updateViewport = () => setTimelineViewport({ left: body.scrollLeft, width: body.clientWidth });
    const observer = new ResizeObserver(updateViewport);
    observer.observe(body);
    const frame = requestAnimationFrame(updateViewport);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [rowModels.length]);

  const syncFromTimeline = () => {
    if (headerRef.current && bodyRef.current) headerRef.current.scrollLeft = bodyRef.current.scrollLeft;
    if (milestoneLaneRef.current && bodyRef.current) milestoneLaneRef.current.scrollLeft = bodyRef.current.scrollLeft;
    if (bodyRef.current) {
      const { scrollLeft, clientWidth } = bodyRef.current;
      updateCalendarLabels(scrollLeft);
      setTimelineViewport((current) =>
        Math.abs(current.left - scrollLeft) < 1 && current.width === clientWidth
          ? current
          : { left: scrollLeft, width: clientWidth },
      );
    }
    if (leftBodyRef.current && bodyRef.current) leftBodyRef.current.scrollTop = bodyRef.current.scrollTop;
  };

  const todayPosition = today >= TIMELINE_START && today <= TIMELINE_END
    ? positionForDate(todayISO, zoom, scale)
    : null;
  const milestoneTarget = rowModels.find((row) => row.task.id === selectedTaskId && !row.hasChildren)
    ?? rowModels.find((row) => !row.hasChildren);

  const commitScheduleChange = (id: string, startDate: string, endDate: string) => {
    setPreviews((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    onScheduleChange(id, startDate, endDate);
  };

  const creationStart = (
    event: React.PointerEvent<HTMLDivElement>,
    task: Task,
  ) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("[data-schedule-id], button, a")) return;
    if (bodyRef.current) bodyRef.current.scrollTo({ left: bodyRef.current.scrollLeft, behavior: "auto" });
    const rect = event.currentTarget.getBoundingClientRect();
    const position = Math.max(0, Math.min(totalWidth - 1, event.clientX - rect.left));
    const date = adjustToWorkingDay(dateForPosition(position, zoom, scale), weekendWork, 1);
    creation.current = {
      pointerId: event.pointerId,
      taskId: task.id,
      startX: event.clientX,
      startY: event.clientY,
      startPosition: position,
      startDate: date,
      endDate: date,
      dragging: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelectTask(task.id);
    if (event.pointerType === "mouse") event.preventDefault();
  };

  const creationMove = (
    event: React.PointerEvent<HTMLDivElement>,
    task: Task,
  ) => {
    const current = creation.current;
    if (!current || current.pointerId !== event.pointerId || current.taskId !== task.id) return;
    const deltaX = event.clientX - current.startX;
    const deltaY = event.clientY - current.startY;
    if (!current.dragging && Math.abs(deltaX) < 6) return;
    if (!current.dragging && Math.abs(deltaY) > Math.abs(deltaX)) return;
    event.preventDefault();
    current.dragging = true;
    const rect = event.currentTarget.getBoundingClientRect();
    const position = Math.max(0, Math.min(totalWidth - 1, event.clientX - rect.left));
    const firstPosition = Math.min(current.startPosition, position);
    const lastPosition = Math.max(current.startPosition, position);
    const range = normalizeRange(
      dateForPosition(firstPosition, zoom, scale),
      endDateForPosition(lastPosition, zoom, scale),
      weekendWork,
    );
    current.startDate = range.startDate;
    current.endDate = range.endDate;
    setCreationPreview({ taskId: task.id, ...range });
  };

  const creationEnd = (
    event: React.PointerEvent<HTMLDivElement>,
    task: Task,
  ) => {
    const current = creation.current;
    if (!current || current.pointerId !== event.pointerId || current.taskId !== task.id) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    creation.current = null;
    setCreationPreview(null);
    onAddSchedule(task, current.startDate, current.endDate);
  };

  const creationCancel = () => {
    creation.current = null;
    setCreationPreview(null);
  };

  const revealSchedule = (taskId: string, date: string) => {
    onSelectTask(taskId);
    const body = bodyRef.current;
    if (!body) return;
    body.scrollTo({
      left: Math.max(0, positionForDate(date, zoom, scale) - body.clientWidth * 0.42),
      behavior: "smooth",
    });
  };

  const updateConnection = (next: ConnectionDraft | null) => {
    connectionRef.current = next;
    setConnectionDraft(next);
  };

  const clearConnection = () => {
    connectionListenersRef.current?.();
    connectionListenersRef.current = null;
    updateConnection(null);
  };

  const contentPoint = (clientX: number, clientY: number) => {
    const rect = contentRef.current?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  };

  const completeConnection = (targetTaskId: string) => {
    const draft = connectionRef.current;
    if (!draft) return;
    const predecessorId = draft.mode === "replace-predecessor" ? targetTaskId : draft.fixedTaskId;
    const successorId = draft.mode === "replace-predecessor" ? draft.fixedTaskId : targetTaskId;
    const predecessor = allTasks.find((task) => task.id === predecessorId);
    const successor = allTasks.find((task) => task.id === successorId);
    const originalSuccessorId = draft.originalSuccessorId;
    clearConnection();
    if (!predecessor || !successor) return;
    if (predecessorId === successorId) {
      onDependencyError("不能将任务连接到自身，请选择另一项任务");
      return;
    }
    if (allTasks.some((task) => task.parentId === predecessorId) || allTasks.some((task) => task.parentId === successorId)) {
      onDependencyError("依赖关系仅支持工作包，请先选择不含下级的任务");
      return;
    }
    if (createsDependencyCycle(allTasks, successorId, predecessorId)) {
      onDependencyError("该连接会形成循环依赖，已取消");
      return;
    }
    void (async () => {
      try {
        await onDependencyChange(successorId, predecessorId);
        if (originalSuccessorId && originalSuccessorId !== successorId) {
          await onDependencyChange(originalSuccessorId, null);
        }
      } catch {
        // The workspace data source has already rolled back and reported the write failure.
      }
    })();
  };

  const listenForConnection = (event: React.PointerEvent<HTMLElement>) => {
    connectionListenersRef.current?.();
    const pointerId = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(pointerId);
    } catch {
      // Window listeners still provide drag tracking when pointer capture is unavailable.
    }
    const move = (next: PointerEvent) => {
      const draft = connectionRef.current;
      if (!draft || draft.pointerId !== next.pointerId) return;
      const moved = draft.moved || Math.hypot(next.clientX - draft.startClient.x, next.clientY - draft.startClient.y) > 5;
      const target = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>("[data-connection-task-id]");
      updateConnection({
        ...draft,
        pointer: contentPoint(next.clientX, next.clientY),
        moved,
        targetTaskId: target?.dataset.connectionTaskId ?? null,
      });
      if (moved) next.preventDefault();
    };
    const up = (next: PointerEvent) => {
      const draft = connectionRef.current;
      if (!draft || draft.pointerId !== next.pointerId) return;
      connectionListenersRef.current?.();
      connectionListenersRef.current = null;
      if (!draft.moved) {
        updateConnection({ ...draft, awaiting: true, targetTaskId: null });
        return;
      }
      const target = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>("[data-connection-task-id]");
      if (target?.dataset.connectionTaskId) completeConnection(target.dataset.connectionTaskId);
      else clearConnection();
    };
    const cancel = () => clearConnection();
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    connectionListenersRef.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  };

  const startConnection = (event: React.PointerEvent<HTMLElement>, schedule: Schedule) => {
    event.preventDefault();
    event.stopPropagation();
    const existing = connectionRef.current;
    if (existing?.awaiting) {
      if (existing.mode === "new" && existing.originScheduleId === schedule.id) clearConnection();
      else completeConnection(schedule.taskId);
      return;
    }
    if (allTasks.some((task) => task.parentId === schedule.taskId)) {
      onDependencyError("父级任务由下级自动汇总，请从具体工作包建立依赖");
      return;
    }
    const point = contentPoint(event.clientX, event.clientY);
    updateConnection({
      mode: "new",
      fixedTaskId: schedule.taskId,
      originScheduleId: schedule.id,
      anchor: point,
      pointer: point,
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      moved: false,
      awaiting: false,
      targetTaskId: null,
    });
    listenForConnection(event);
  };

  const clickConnection = (schedule: Schedule) => {
    const existing = connectionRef.current;
    if (existing?.awaiting) {
      if (existing.mode === "new" && existing.originScheduleId === schedule.id) clearConnection();
      else completeConnection(schedule.taskId);
      return;
    }
    if (allTasks.some((task) => task.parentId === schedule.taskId)) {
      onDependencyError("父级任务由下级自动汇总，请从具体工作包建立依赖");
      return;
    }
    const element = document.querySelector<HTMLElement>(`[data-schedule-id="${CSS.escape(schedule.id)}"]`);
    const rect = element?.getBoundingClientRect();
    const point = contentPoint(rect ? rect.left + rect.width / 2 : 0, rect ? rect.top + rect.height / 2 : 0);
    updateConnection({
      mode: "new",
      fixedTaskId: schedule.taskId,
      originScheduleId: schedule.id,
      anchor: point,
      pointer: point,
      pointerId: -1,
      startClient: { x: 0, y: 0 },
      moved: false,
      awaiting: true,
      targetTaskId: null,
    });
  };

  const startRewire = (
    event: React.PointerEvent<SVGCircleElement>,
    link: (typeof dependencyLinks)[number],
    end: "source" | "target",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const point = contentPoint(event.clientX, event.clientY);
    updateConnection({
      mode: end === "target" ? "replace-successor" : "replace-predecessor",
      fixedTaskId: end === "target" ? link.predecessorTaskId : link.successorTaskId,
      originScheduleId: end === "target" ? link.predecessorScheduleId : link.successorScheduleId,
      originalSuccessorId: end === "target" ? link.successorTaskId : undefined,
      anchor: end === "target" ? link.from : link.to,
      pointer: point,
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      moved: false,
      awaiting: false,
      targetTaskId: null,
    });
    listenForConnection(event as unknown as React.PointerEvent<HTMLElement>);
  };

  const resizeStart = (event: React.PointerEvent<HTMLElement>, kind: ResizeSession["kind"], initial: number, taskId?: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    resizeRef.current = { kind, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, initial, taskId };
    event.currentTarget.setPointerCapture(event.pointerId);
    setActiveResize(kind);
  };

  const resizeMove = (event: React.PointerEvent<HTMLElement>) => {
    const session = resizeRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    event.preventDefault();
    if (session.kind === "pane") {
      setTaskPaneWidth(Math.max(160, Math.min(560, Math.round(session.initial + event.clientX - session.startX))));
    } else if (session.kind === "owner") {
      const next = Math.max(64, Math.min(200, Math.round(session.initial + event.clientX - session.startX)));
      setOwnerWidth(next);
      setTaskPaneWidth((current) => Math.max(current, next + 120));
    } else if (session.kind === "row" && session.taskId) {
      const height = Math.max(58, Math.min(360, Math.round(session.initial + event.clientY - session.startY)));
      setRowHeights((current) => ({ ...current, [session.taskId!]: height }));
    } else if (session.kind === "workspace") {
      setWorkspaceHeight(Math.max(240, Math.min(1400, Math.round(session.initial + event.clientY - session.startY))));
    }
  };

  const resizeEnd = (event: React.PointerEvent<HTMLElement>) => {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    setActiveResize(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  if (!rowModels.length) {
    return (
      <div className="empty-workspace">
        <ChevronsUpDown size={28} />
        <h2>{hiddenCount ? "当前没有可见任务" : "没有匹配的任务"}</h2>
        <p>{hiddenCount ? `有 ${hiddenCount} 项任务被手动隐藏，可单独恢复或全部显示。` : "调整搜索词或状态筛选，即可恢复时间轴。"}</p>
        {hiddenCount > 0 && <button type="button" className="reset-layout-button" onClick={onRestoreHidden}><Eye size={15} />全部显示</button>}
      </div>
    );
  }

  return (
    <div
      ref={workspaceRef}
      className={`timeline-workspace ${weekendWork ? "weekends-working" : "weekends-off"} ${showOwners ? "" : "owners-hidden"} ${dependencyEditing ? "dependency-editing" : ""} ${activeResize ? `is-resizing-${activeResize}` : ""} ${connectionDraft ? "is-connecting" : ""}`}
      data-testid="timeline-workspace"
      data-scale={scale}
      style={{
        height: workspaceHeight ?? undefined,
        flex: workspaceHeight ? "0 0 auto" : undefined,
        "--task-pane-width": `${taskPaneWidth}px`,
        "--owner-column-width": `${showOwners ? ownerWidth : 0}px`,
      } as React.CSSProperties}
    >
      <section className="task-pane" aria-label="WBS 任务层级">
        <div className="task-pane-header">
          <span className="col-title">任务名称</span>
          {showOwners && (
            <span className="col-owner">责任人
              <i
                className="column-resize-handle owner-resize-handle"
                role="separator"
                tabIndex={0}
                aria-label="调整责任人列宽"
                aria-orientation="vertical"
                title="拖动调整责任人列宽 · 双击恢复"
                onPointerDown={(event) => resizeStart(event, "owner", ownerWidth)}
                onPointerMove={resizeMove}
                onPointerUp={resizeEnd}
                onPointerCancel={resizeEnd}
                onDoubleClick={() => setOwnerWidth(96)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  setOwnerWidth((current) => Math.max(64, Math.min(200, current + (event.key === "ArrowRight" ? 8 : -8))));
                }}
              />
            </span>
          )}
        </div>
        <i
          className="column-resize-handle task-pane-resize-handle"
          role="separator"
          tabIndex={0}
          aria-label="调整任务区宽度"
          aria-orientation="vertical"
          title="拖动调整任务区宽度 · 双击恢复"
          onPointerDown={(event) => resizeStart(event, "pane", taskPaneWidth)}
          onPointerMove={resizeMove}
          onPointerUp={resizeEnd}
          onPointerCancel={resizeEnd}
          onDoubleClick={() => setTaskPaneWidth(280)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            setTaskPaneWidth((current) => Math.max(160, Math.min(560, current + (event.key === "ArrowRight" ? 16 : -16))));
          }}
        />
        {showMilestones && (
          <div className="milestone-pane-header" style={{ height: milestoneLaneHeight }} aria-label="独立里程碑栏">
            <span className="milestone-header-diamond" aria-hidden="true" />
            <span><strong>里程碑</strong><small>{milestoneItems.length ? `${milestoneLaneCount} 行 · ${milestoneItems.length} 个节点` : "自动多行"}</small></span>
            {milestoneTarget && <button type="button" className="milestone-add-button" onClick={() => onAddMilestone(milestoneTarget.task)} aria-label={`为${milestoneTarget.task.title}添加里程碑`} title={`添加到 ${milestoneTarget.task.title}`}><Plus size={13} />节点</button>}
          </div>
        )}
        <div
          className="task-pane-body"
          ref={leftBodyRef}
          onScroll={() => {
            if (bodyRef.current && leftBodyRef.current) bodyRef.current.scrollTop = leftBodyRef.current.scrollTop;
          }}
        >
          {rowModels.map(({ task, depth, hasChildren, ownSchedules, height }) => (
            <div
              key={task.id}
              className={`task-row ${selectedTaskId === task.id ? "selected" : ""} ${hasChildren ? "is-group" : ""} status-${task.status}`}
              style={{ height }}
              data-task-id={task.id}
              data-connection-task-id={task.id}
            >
              <div className="col-title task-title-cell" style={{ paddingLeft: depth * 14 }}>
                {hasChildren ? (
                  <button className="expand-button" onClick={() => onToggleExpand(task)} aria-label={task.expanded ? `收起${task.title}` : `展开${task.title}`}>
                    {task.expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </button>
                ) : <span className="tree-leaf-mark" />}
                <button className="task-title-button" onClick={() => onSelectTask(task.id)} onDoubleClick={() => onEditTask(task)} title={`${task.title}\n单击选中，双击编辑`}>
                  <span className={`status-dot status-${task.status}`} />
                  <span className="task-title-copy">
                    <span className="task-title-text">{task.title}</span>
                    {ownSchedules.some((schedule) => schedule.kind === "milestone") && <span className="task-milestone-meta">◆ {ownSchedules.find((schedule) => schedule.kind === "milestone")?.title}</span>}
                  </span>
                </button>
                {ownSchedules.length > 1 && <span className="schedule-count">{ownSchedules.length}</span>}
                {task.predecessorId && (
                  <span
                    className={`dependency-badge ${issues.has(task.id) ? "is-conflict" : ""}`}
                    title={issues.get(task.id)
                      ? `依赖冲突：应不早于 ${issues.get(task.id)!.expectedStart} 开始`
                      : "已设置前置任务 · 完成—开始"}
                  >
                    <Link2 size={11} />
                  </span>
                )}
                <div className="task-inline-actions">
                  <button className="task-visibility-button" onClick={() => onToggleVisibility(task)} aria-label={`隐藏${task.title}`} title={`隐藏${task.title}${hasChildren ? "及其下级" : ""}`}><EyeOff size={13} /></button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className="task-more-button" aria-label={`${task.title}更多操作`}><MoreHorizontal size={15} /></button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="row-menu">
                      <DropdownMenuItem onSelect={() => onEditTask(task)}><Pencil size={15} />编辑任务与上级</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAddSchedule(task)}><CalendarPlus size={15} />添加日程</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAddMilestone(task)}><Plus size={15} />添加里程碑</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAddChild(task)}><Plus size={15} />添加子任务</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => onDeleteTask(task)}><Trash2 size={15} />删除任务</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
              {showOwners && <span className="col-owner task-owner" title={task.owner}>{task.owner}</span>}
              <i
                className="row-resize-handle"
                role="separator"
                tabIndex={0}
                aria-label={`调整${task.title}行高`}
                aria-orientation="horizontal"
                title="拖动调整此行高度 · 双击恢复自动"
                onPointerDown={(event) => resizeStart(event, "row", height, task.id)}
                onPointerMove={resizeMove}
                onPointerUp={resizeEnd}
                onPointerCancel={resizeEnd}
                onDoubleClick={() => setRowHeights((current) => {
                  const next = { ...current };
                  delete next[task.id];
                  return next;
                })}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  setRowHeights((current) => ({ ...current, [task.id]: Math.max(58, Math.min(360, height + (event.key === "ArrowDown" ? 8 : -8))) }));
                }}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="timeline-pane" aria-label="可拖拽日程时间轴">
        <div className="timeline-header" ref={headerRef}>
          <div style={{ width: totalWidth }} className="timeline-header-inner">
            <div className="year-row">
              {groups.years.map((group) => <div key={group.key} className="year-group" data-calendar-group data-start={group.start * unitWidth} data-width={group.count * unitWidth} style={{ left: group.start * unitWidth, width: group.count * unitWidth }}><span>{group.label}</span></div>)}
            </div>
            <div className="month-row">
              {groups.months.map((group) => <div key={group.key} className="month-group" data-calendar-group data-start={group.start * unitWidth} data-width={group.count * unitWidth} style={{ left: group.start * unitWidth, width: group.count * unitWidth }}><span>{group.label}</span></div>)}
            </div>
            <div className="date-row">
              {columns.map((date, index) => (
                <div
                  key={date.toISOString()}
                  className={`date-cell ${isWeekend(date) && zoom === "day" ? "weekend" : ""} ${isSameDay(date, today) ? "today" : ""}`}
                  style={{ left: index * unitWidth, width: unitWidth }}
                  title={isWeekend(date) && !weekendWork ? "周末 · 当前不加班" : undefined}
                >
                  {zoom === "day" ? (
                    <>
                      {scale >= 0.65 && <span>{format(date, "E", { locale: zhCN })}</span>}
                      <strong>{format(date, "d")}</strong>
                    </>
                  ) : (
                    <><span>{format(date, "M/d")} 起</span>{scale >= 0.75 && <strong>7 天</strong>}</>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        {showMilestones && (
          <div
            className="milestone-lane-viewport"
            ref={milestoneLaneRef}
            style={{ height: milestoneLaneHeight }}
            aria-label={`项目里程碑，共 ${milestoneItems.length} 个`}
          >
            <div className="milestone-lane-content" style={{ width: totalWidth, height: milestoneLaneHeight }}>
              {todayPosition !== null && (
                <span className="milestone-today-line" style={{ left: todayPosition + unitWidth / 2 }} aria-hidden="true" />
              )}
              {milestoneItems.map(({ schedule, task, left, lane, labelWidth }) => (
                <button
                  type="button"
                  key={schedule.id}
                  className={`milestone-lane-item milestone-color-${schedule.color}`}
                  style={{ left, top: lane * 36 + 6, width: labelWidth + 20 }}
                  onClick={() => {
                    onSelectTask(task.id);
                    onEditSchedule(schedule);
                  }}
                  data-milestone-id={schedule.id}
                  title={`${task.code} ${task.title}\n${schedule.title} · ${schedule.startDate}\n点击编辑里程碑`}
                  aria-label={`编辑里程碑${schedule.title}，${schedule.startDate}`}
                >
                  <span className="milestone-diamond" aria-hidden="true" />
                  <span className="milestone-lane-copy">
                    <strong>{schedule.title}</strong>
                    <small>{task.title} · {formatShortDate(schedule.startDate)}</small>
                  </span>
                </button>
              ))}
              {!milestoneItems.length && (
                <span className="milestone-lane-empty" style={{ left: timelineViewport.left + 14 }}>暂无里程碑，可在日程编辑中创建</span>
              )}
            </div>
          </div>
        )}
        <div className="timeline-body" ref={bodyRef} onScroll={syncFromTimeline}>
          <div ref={contentRef} className={`timeline-content zoom-${zoom}`} style={{ width: totalWidth, height: totalHeight, "--unit-width": `${unitWidth}px` } as React.CSSProperties}>
            {todayPosition !== null && (
              <>
                <div className="today-band" style={{ left: todayPosition, width: unitWidth }} />
                <div className="today-line" style={{ left: todayPosition + unitWidth / 2 }}><span>今天</span></div>
              </>
            )}
            {offscreenIndicators.map((indicator) => {
              const left = indicator.side === "left"
                ? timelineViewport.left + 8
                : timelineViewport.left + timelineViewport.width - 64;
              return (
                <button
                  key={indicator.id}
                  type="button"
                  className={`offscreen-indicator is-${indicator.side}`}
                  style={{ left, top: indicator.top }}
                  onClick={() => revealSchedule(indicator.task.id, indicator.targetDate)}
                  aria-label={`查看${indicator.task.title}视口${indicator.side === "left" ? "左侧" : "右侧"}的 ${indicator.count} 段日程`}
                  title={`${indicator.side === "left" ? "此前" : "此后"}还有 ${indicator.count} 段日程 · 点击定位`}
                >
                  {indicator.side === "left" && <ArrowLeft size={13} />}
                  <span>{indicator.count} 段</span>
                  {indicator.side === "right" && <ArrowRight size={13} />}
                </button>
              );
            })}
            {showDependencies && dependencyLinks.length > 0 && (
              <svg className="dependency-layer" width={totalWidth} height={totalHeight} role="img" aria-label={`${dependencyLinks.length} 条任务前置依赖连线`}>
                <defs>
                  <marker id="dependency-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 8 4 L 0 8 z" />
                  </marker>
                  <marker id="dependency-arrow-conflict" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 8 4 L 0 8 z" />
                  </marker>
                </defs>
                {dependencyLinks.map((link) => (
                  <g
                    key={link.id}
                    className={`dependency-link ${link.conflict ? "is-conflict" : ""}`}
                    data-predecessor-task-id={link.predecessorTaskId}
                    data-successor-task-id={link.successorTaskId}
                    onDoubleClick={() => {
                      if (!window.confirm("移除这条前置依赖？")) return;
                      void onDependencyChange(link.successorTaskId, null).catch(() => undefined);
                    }}
                  >
                    <title>{link.title}{link.conflict ? " · 依赖冲突" : " · 完成—开始"}。拖动端点改接，双击移除。</title>
                    <path className="dependency-link-hit" d={link.path} />
                    <path className="dependency-link-halo" d={link.path} />
                    <path
                      className="dependency-link-path"
                      d={link.path}
                      markerEnd={`url(#${link.conflict ? "dependency-arrow-conflict" : "dependency-arrow"})`}
                    />
                    <circle className="dependency-endpoint is-source" cx={link.from.x} cy={link.from.y} r={dependencyEditing ? 5 : 3.5} onPointerDown={(event) => startRewire(event, link, "source")}><title>拖动更换前置任务</title></circle>
                    <circle className="dependency-endpoint is-target" cx={link.to.x} cy={link.to.y} r={dependencyEditing ? 5 : 3.5} onPointerDown={(event) => startRewire(event, link, "target")}><title>拖动更换后续任务</title></circle>
                  </g>
                ))}
              </svg>
            )}
            {connectionDraft && (
              <svg className="dependency-draft-layer" width={totalWidth} height={totalHeight} aria-hidden="true">
                <path
                  d={`M ${connectionDraft.anchor.x} ${connectionDraft.anchor.y} C ${connectionDraft.anchor.x + Math.max(36, (connectionDraft.pointer.x - connectionDraft.anchor.x) / 2)} ${connectionDraft.anchor.y}, ${connectionDraft.pointer.x - Math.max(36, (connectionDraft.pointer.x - connectionDraft.anchor.x) / 2)} ${connectionDraft.pointer.y}, ${connectionDraft.pointer.x} ${connectionDraft.pointer.y}`}
                />
                <circle cx={connectionDraft.anchor.x} cy={connectionDraft.anchor.y} r="5" />
                <circle cx={connectionDraft.pointer.x} cy={connectionDraft.pointer.y} r="4" />
              </svg>
            )}
            {rowModels.map(({ task, ownSchedules, treeSchedules, layout, summaryRange, summaryOffset, height }) => {
              const summaryLeft = summaryRange ? positionForDate(summaryRange.start, zoom, scale) : 0;
              const summaryWidth = summaryRange ? widthForRange(summaryRange.start, summaryRange.end, zoom, scale) : 0;
              const summaryLabel = summaryRange
                ? formatSummaryLabel(summaryTemplate, task, summaryRange, treeSchedules.length, weekendWork, summaryUnit)
                : "";
              return (
                <div
                  key={task.id}
                  className={`timeline-row ${selectedTaskId === task.id ? "selected" : ""} ${connectionDraft?.targetTaskId === task.id ? "is-dependency-target" : ""}`}
                  style={{ height }}
                  onPointerDown={(event) => creationStart(event, task)}
                  onPointerMove={(event) => creationMove(event, task)}
                  onPointerUp={(event) => creationEnd(event, task)}
                  onPointerCancel={creationCancel}
                  data-task-timeline-id={task.id}
                  data-connection-task-id={task.id}
                  aria-label={`${task.title}空白时间轴，单击添加日程，拖动选择日期范围`}
                >
                  {summaryRange && (
                    <div
                      className="summary-bar"
                      style={{ left: summaryLeft, width: summaryWidth }}
                      title={`自动汇总全部后代日程\n${summaryRange.start} → ${summaryRange.end}\n${summaryLabel}`}
                      aria-label={`${task.title}父级汇总，${summaryLabel}，${summaryRange.start}至${summaryRange.end}`}
                      role="img"
                      data-summary-task-id={task.id}
                      data-start={summaryLeft}
                      data-width={summaryWidth}
                    >
                      <i className="summary-progress" style={{ width: `${task.progress}%` }} aria-hidden="true" />
                      <span className="summary-label">{summaryLabel}</span>
                    </div>
                  )}
                  {creationPreview?.taskId === task.id && (
                    <div
                      className="creation-preview"
                      style={{
                        left: positionForDate(creationPreview.startDate, zoom, scale),
                        width: widthForRange(creationPreview.startDate, creationPreview.endDate, zoom, scale),
                        top: summaryOffset + 7,
                      }}
                    >
                      <span>{formatShortDate(creationPreview.startDate)} — {formatShortDate(creationPreview.endDate)}</span>
                    </div>
                  )}
                  {ownSchedules.map((schedule) => (
                    <ScheduleBar
                      key={schedule.id}
                      schedule={schedule}
                      zoom={zoom}
                      scale={scale}
                      weekendWork={weekendWork}
                      top={summaryOffset + (layout.lanes.get(schedule.id) ?? 0) * 44 + 7}
                      onOpen={() => onEditSchedule(schedule)}
                      onPreview={(id, startDate, endDate) => setPreviews((current) => ({ ...current, [id]: { startDate, endDate } }))}
                      onChange={commitScheduleChange}
                      dependencyEditing={dependencyEditing}
                      onConnectionPointer={startConnection}
                      onConnectionClick={clickConnection}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </section>
      <i
        className="workspace-height-handle"
        role="separator"
        tabIndex={0}
        aria-label="调整日程显示区域高度"
        aria-orientation="horizontal"
        title="拖动调整日程区域高度 · 双击恢复自适应"
        onPointerDown={(event) => resizeStart(event, "workspace", workspaceRef.current?.getBoundingClientRect().height ?? 480)}
        onPointerMove={resizeMove}
        onPointerUp={resizeEnd}
        onPointerCancel={resizeEnd}
        onDoubleClick={() => setWorkspaceHeight(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const current = workspaceHeight ?? workspaceRef.current?.getBoundingClientRect().height ?? 480;
          setWorkspaceHeight(Math.max(240, Math.min(1400, current + (event.key === "ArrowDown" ? 24 : -24))));
        }}
      ><GripHorizontal size={15} /></i>
    </div>
  );
});
