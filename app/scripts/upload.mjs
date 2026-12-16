import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = JSON.parse(readFileSync(path.join(root, "app.json"), "utf8"));
const block = JSON.parse(readFileSync(path.join(root, ".feishu", "block.json"), "utf8"));

if (!/^cli_\w+$/i.test(app.appId ?? "") || !/^blk_\w+$/i.test(block.blockTypeID ?? "")) {
  console.error("请先在 app.json 填写真实 App ID（cli_…），并在 .feishu/block.json 填写数据表视图能力的 BlockTypeID（blk_…）。");
  console.error("不要填写 App Secret；本插件不需要也不应打包任何密钥。");
  process.exit(1);
}

const run = (command, args, cwd) => {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run("npm", ["run", "build"], root);
const staging = mkdtempSync(path.join(tmpdir(), "xu-wbs-feishu-upload-"));
const viewDir = path.join(staging, "table-view");
try {
  mkdirSync(viewDir, { recursive: true });
  writeFileSync(path.join(staging, "app.json"), JSON.stringify(app, null, 2));
  writeFileSync(path.join(viewDir, "block.json"), JSON.stringify(block, null, 2));
  cpSync(path.join(root, "dist"), path.join(viewDir, "dist"), { recursive: true });
  const opdev = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "opdev.cmd" : "opdev");
  run(opdev, ["upload", "./dist"], viewDir);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
