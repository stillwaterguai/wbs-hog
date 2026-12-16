import { createDemoDataSource } from "./demo";
import type { WorkspaceDataSource } from "./types";

/**
 * 运行环境判定。插件以「服务地址」形式被飞书多维表格放进 iframe 运行：
 * 1. `?runtime=demo` / `?runtime=feishu` 用于本地强制切换；
 * 2. 被任意页面以 iframe 嵌入时按飞书环境处理（插件不会以其他方式被嵌入）；
 * 3. 顶层打开但 referrer 来自飞书域名时同样视为飞书环境（如从多维表格内新标签页打开）。
 */
export function isFeishuRuntime() {
  if (typeof window === "undefined") return false;
  const forced = new URLSearchParams(window.location.search).get("runtime");
  if (forced === "demo") return false;
  if (forced === "feishu") return true;
  if (window.self !== window.top) return true;
  return /(?:feishu\.cn|larksuite\.com|larkoffice\.com)/i.test(document.referrer);
}

export async function createWorkspaceDataSource(): Promise<WorkspaceDataSource> {
  if (isFeishuRuntime()) {
    const { createFeishuDataSource } = await import("./feishu");
    return createFeishuDataSource();
  }
  return createDemoDataSource();
}
