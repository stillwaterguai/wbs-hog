import { isFeishuRuntime } from "@/data/runtime";

export function registerDemoServiceWorker() {
  if (process.env.NODE_ENV !== "production" || isFeishuRuntime() || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("service-worker.js").catch(() => {
      // The demo remains fully usable when offline installation is unavailable.
    });
  });
}
