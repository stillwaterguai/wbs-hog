import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachWeekOfInterval,
  endOfWeek,
  format,
  isSameDay,
  isWeekend,
  parseISO,
  startOfWeek,
} from "date-fns";
import { zhCN } from "date-fns/locale";

export const DAY_WIDTH = 44;
export const WEEK_WIDTH = 112;
export const TIMELINE_START = startOfWeek(new Date(2026, 0, 1), { weekStartsOn: 1 });
export const TIMELINE_END = endOfWeek(new Date(2027, 11, 31), { weekStartsOn: 1 });
export const DAY_COLUMNS = eachDayOfInterval({ start: TIMELINE_START, end: TIMELINE_END });
export const WEEK_COLUMNS = eachWeekOfInterval(
  { start: TIMELINE_START, end: TIMELINE_END },
  { weekStartsOn: 1 },
);

export type TimelineZoom = "day" | "week";

export function parseDate(value: string) {
  return parseISO(value);
}

export function toISODate(value: Date) {
  return format(value, "yyyy-MM-dd");
}

export function shiftDate(value: string, amount: number) {
  return toISODate(addDays(parseDate(value), amount));
}

export function daysBetween(from: Date, to: Date) {
  return differenceInCalendarDays(to, from);
}

export function unitWidthFor(zoom: TimelineZoom, scale = 1) {
  return (zoom === "day" ? DAY_WIDTH : WEEK_WIDTH) * scale;
}

export function positionForDate(value: string, zoom: TimelineZoom, scale = 1) {
  const unitDays = zoom === "day" ? 1 : 7;
  return (daysBetween(TIMELINE_START, parseDate(value)) / unitDays) * unitWidthFor(zoom, scale);
}

export function widthForRange(start: string, end: string, zoom: TimelineZoom, scale = 1) {
  const days = daysBetween(parseDate(start), parseDate(end)) + 1;
  const unitDays = zoom === "day" ? 1 : 7;
  const unitWidth = unitWidthFor(zoom, scale);
  return Math.max((zoom === "day" ? 24 : 18) * scale, (days / unitDays) * unitWidth - 4);
}

export function dateForPosition(position: number, zoom: TimelineZoom, scale = 1) {
  const unitDays = zoom === "day" ? 1 : 7;
  const units = Math.max(0, Math.floor(position / unitWidthFor(zoom, scale)));
  return toISODate(addDays(TIMELINE_START, units * unitDays));
}

export function endDateForPosition(position: number, zoom: TimelineZoom, scale = 1) {
  const start = dateForPosition(position, zoom, scale);
  return zoom === "week" ? shiftDate(start, 6) : start;
}

export function isWorkingDate(value: string, weekendWork: boolean) {
  return weekendWork || !isWeekend(parseDate(value));
}

export function adjustToWorkingDay(value: string, weekendWork: boolean, direction: -1 | 1 = 1) {
  if (weekendWork) return value;
  let result = value;
  for (let index = 0; index < 14 && isWeekend(parseDate(result)); index += 1) {
    result = shiftDate(result, direction);
  }
  return result;
}

export function nextWorkingDate(value: string, weekendWork: boolean) {
  return adjustToWorkingDay(shiftDate(value, 1), weekendWork, 1);
}

export function shiftWorkingDate(value: string, amount: number, weekendWork: boolean) {
  if (weekendWork) return shiftDate(value, amount);
  if (weekendWork) return shiftDate(value, amount);
  const direction = amount < 0 ? -1 : 1;
  let result = adjustToWorkingDay(value, false, direction);
  let remaining = Math.abs(Math.round(amount));
  while (remaining > 0) {
    result = shiftDate(result, direction);
    if (!isWeekend(parseDate(result))) remaining -= 1;
  }
  return result;
}

export function shiftForTimeline(
  value: string,
  units: number,
  zoom: TimelineZoom,
  weekendWork: boolean,
) {
  if (zoom === "week") {
    return adjustToWorkingDay(shiftDate(value, units * 7), weekendWork, units < 0 ? -1 : 1);
  }
  return shiftWorkingDate(value, units, weekendWork);
}

export function normalizeRange(start: string, end: string, weekendWork: boolean) {
  if (weekendWork) return { startDate: start, endDate: end };
  const startDate = adjustToWorkingDay(start, false, 1);
  let endDate = adjustToWorkingDay(end, false, -1);
  if (startDate > endDate) {
    endDate = startDate;
  }
  return { startDate, endDate };
}

export function workingDaysBetween(start: string, end: string, weekendWork: boolean) {
  if (weekendWork) return daysBetween(parseDate(start), parseDate(end)) + 1;
  let count = 0;
  for (let date = start; date <= end; date = shiftDate(date, 1)) {
    if (!isWeekend(parseDate(date))) count += 1;
  }
  return count;
}

export function formatShortDate(value: string) {
  return format(parseDate(value), "M月d日", { locale: zhCN });
}

export function formatFullDate(value: string) {
  return format(parseDate(value), "yyyy年M月d日 EEE", { locale: zhCN });
}

export { format, isSameDay, isWeekend };
