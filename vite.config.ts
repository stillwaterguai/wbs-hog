import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = import.meta.dirname;

// 插件被飞书以「服务地址」形式直接加载，产物是纯静态站点：
// build 输出到 dist/，GitHub Actions 把它发布到 GitHub Pages。
export default defineConfig({
  // 相对路径，兼容 https://<user>.github.io/<repo>/ 这类子路径托管。
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
    },
  },
  server: {
    port: 3000,
    host: "0.0.0.0",
  },
  preview: {
    port: 4173,
    host: "0.0.0.0",
  },
  build: {
    outDir: path.resolve(root, "dist"),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
