import { createDemoDataSource } from "./demo";
import type { WorkspaceDataSource } from "./types";

export function isFeishuRuntime() {
  if (typeof window === "undefined") return false;
  const forced = new URLSearchParams(window.location.search).get("runtime");
  if (forced === "demo") return false;
  if (forced === "feishu") return true;
  const embedded = window.self !== window.top;
  return embedded && /(?:feishu\.cn|larksuite\.com)/i.test(document.referrer);
}

export async function createWorkspaceDataSource(): Promise<WorkspaceDataSource> {
  if (isFeishuRuntime()) {
    const { createFeishuDataSource } = await import("./feishu");
    return createFeishuDataSource();
  }
  return createDemoDataSource();
}
