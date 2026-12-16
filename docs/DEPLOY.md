# 部署与接入：GitHub Pages + 飞书多维表格自定义插件

目标形态：**仓库即插件**。代码推到 GitHub，Actions 自动构建并发布到 GitHub Pages；飞书多维表格用「自定义插件 → 服务地址」加载这个页面即可，不需要上传代码包、不需要 App ID、不需要审核。

```
GitHub 仓库 ──push──▶ GitHub Actions (npm ci / check / test / build) ──▶ GitHub Pages
                                                                          │
                                                        服务地址（https://…/wbs-hog/）
                                                                          ▼
                                              飞书多维表格 → 插件 → 自定义插件
```

## 0. 前置条件

- Node.js ≥ 20.19（本地构建用；CI 里固定 Node 20）
- 一个 GitHub 仓库，默认分支 `master`
- 对目标多维表格有「可编辑」或「可管理」权限（开启高级权限时仅「可管理」可添加插件）

## 1. 推送代码

```bash
git add -A
git commit -m "chore: 改为 GitHub Pages 托管的自定义插件结构"
git push origin master
```

仓库已配置 remote：`https://github.com/stillwaterguai/wbs-hog`。

> **本机 DNS 污染时的推送**：若 `github.com` 被解析到错误地址（`git push` 报 `Failed to connect to github.com port 443`），可先用本地转发脚本把 `github.com` 固定到可用 IP，再走代理推送：
>
> ```powershell
> node .scripts/github-relay.mjs          # 另开一个窗口常驻
> git -c http.proxy=http://127.0.0.1:8899 push origin master
> ```

## 2. 开启 GitHub Pages（已完成）

仓库页面 → **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**（不要选 “Deploy from a branch”）。

本仓库已按此配置好（`build_type = workflow`，站点 `https://stillwaterguai.github.io/wbs-hog/`），默认分支也已改为 `master`。若在别处重建仓库，注意：GitHub 首次启用 Pages 时会自动创建 `github-pages` 环境，其**部署分支白名单**默认只含当时的默认分支；默认分支叫 `main` 而代码推在 `master` 时，`deploy` job 会以「Branch "master" is not allowed to deploy to github-pages」直接失败，需在 Settings → Environments → github-pages → Deployment branches 里把 `master` 加进去。

Pages 对 private 仓库需要 GitHub Pro/Team 及以上；本项目仓库为 public，不含任何密钥。

## 3. 触发并观察构建

`push` 到 `master` 会自动触发 `.github/workflows/deploy-pages.yml`，也可以在 **Actions → Deploy plugin to GitHub Pages → Run workflow** 手动触发。

工作流分两个 job：

1. `build`：`npm ci` → `npm run check`（tsc）→ `npm test`（vitest）→ `npm run build` → 上传 `dist/`
2. `deploy`：把产物发布到 Pages，并输出站点 URL

首次运行需要 1–3 分钟。任一环节失败，整次发布不会生效，飞书侧仍指向上一版。

## 4. 验证页面

发布地址形如：

```
https://<用户名>.github.io/<仓库名>/
# 本项目：https://stillwaterguai.github.io/wbs-hog/
```

用浏览器直接打开会进入**演示模式**（顶部显示「演示模式」），这是预期行为：只有在飞书 iframe 中才会连接真实 Base。页面能正常渲染时间轴，说明静态产物没问题。

![飞书桌面端效果](screenshots/wbs-feishu-desktop.png)

## 5. 在飞书多维表格里新增自定义插件

1. 打开目标多维表格，点击右上角的 **多维表格插件** 图标；
2. 面板底部点击 **自定义插件**；
3. 点击 **+ 新增插件**；
4. 填写：
   - **插件名称**：`序 WBS`
   - **服务地址**：`https://stillwaterguai.github.io/wbs-hog/`（务必带结尾斜杠）
5. 点击 **确定**，插件会出现在「自定义插件」面板中；点开即可在右侧面板里运行。

> 自定义插件默认仅自己可见。面板里的「发布」按钮是提交给飞书官方评估、进入插件市场的入口，本方案不需要点它。

## 6. 首次打开：选表与字段映射

插件打开后点击「数据源」：

![字段映射面板](screenshots/wbs-feishu-mobile-mapping.png)

1. 任务表选 `WBS 任务`，日程表选 `日程`；
2. 插件会按中文字段名自动匹配，逐项核对后保存；
3. 若提示「缺少选项」，先到对应单选字段里补上选项（如 `未开始 / 进行中 / 已完成 / 有风险`、`计划 / 实际 / 里程碑`、`青柠 / 炭黑 / 灰绿 / 陶土 / 雾蓝`）。

映射偏好保存在本浏览器 localStorage（按 Base 区分），不会写进业务表。

## 7. 日常更新

```bash
git add -A && git commit -m "feat: …" && git push
```

Actions 重新发布后，飞书里的插件**刷新页面**即加载新版本，无需重新添加插件。Pages 走 CDN，若仍看到旧界面，强制刷新或等几分钟。

## 8. 排错

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 打开服务地址 404 | Pages 未开启 / 选成了 branch 部署 / 路径少了仓库名 | 检查 Settings → Pages，确认地址是 `/<仓库名>/` |
| `deploy` job 0 步直接失败 | `github-pages` 环境的分支白名单里没有当前分支 | Settings → Environments → github-pages → Deployment branches 加入 `master` |
| `git push` 连不上 github.com | 本机 DNS 把 github.com 解析到不可用地址 | 用 `node .scripts/github-relay.mjs` + `git -c http.proxy=http://127.0.0.1:8899 push` |
| Actions 失败在 `npm ci` | `package-lock.json` 与 `package.json` 不一致 | 本地 `npm install` 后把新的 lock 文件一起提交 |
| 页面白屏、控制台报 MIME/404 | `base` 配置或托管在子路径下路径错误 | 保持 `vite.config.ts` 的 `base: "./"`，重新构建 |
| 飞书里一直显示「演示模式」 | 页面没有被 iframe 嵌入（直接用新标签页打开） | 从插件面板内打开；或地址后加 `?runtime=feishu` 强制连接 |
| 提示无权限 / 403 | 当前账号对该 Base 没有编辑权限，或高级权限限制 | 换有权限的账号，或让管理员授予可编辑/可管理 |
| 字段读取为空 | 字段类型与映射不符（如「进度」不是数字） | 在「数据源」里改映射或调整字段类型 |
| 写回报「缺少选项」 | 单选字段没有对应选项 | 在多维表格里补齐选项 |
| 飞书里页面打不开、加载很慢 | `github.io` 在部分网络下不可达 | 绑定自定义域名 + CDN，或把 `dist/` 放到企业内静态服务器 |
| 一直停在「无法连接飞书多维表格」 | 页面不是在多维表格内打开，或该租户的插件宿主不支持当前 SDK 协议 | 先从「自定义插件」面板内打开；桌面端可把服务地址临时指向 `http://localhost:3000` 用 `npm run dev` 联调 |
| 商品发布报 `deploy failed: Only GitHub repositories are supported` | 「插件代码 GitHub 地址」填成了站点地址（`*.github.io`） | 改成仓库地址 `https://github.com/stillwaterguai/wbs-hog` |
| 商品发布报「插件部署失败，请检查仓库内容后重试」 | 平台不构建，只取仓库里的静态产物，而仓库里没有 `dist/` | `npm run build` 后 `git add -f dist` 提交推送，再发布 |
| 本地用局域网 IP 填服务地址被拦 | https 页面加载 http iframe 属混合内容（localhost 例外） | 用内网穿透（如 `cloudflared tunnel --url http://localhost:3000`）换成 https 地址 |

## 9. 可选：绑定自定义域名

1. 仓库 Settings → Pages → Custom domain 填入域名并保存；
2. 在域名 DNS 里加一条 CNAME 指向 `<用户名>.github.io`；
3. 开启 Enforce HTTPS；
4. 把飞书里的服务地址改成新域名。

自定义域名能显著改善国内访问稳定性，也能规避 `github.io` 被企业网关拦截的情况。

## 10. 可选：上架到插件市场（商品发布）

走「飞书多维表格开发者中心 → 商品管理 → 创建商品」，由飞书托管，用户无需填服务地址。已实测可用的填法：

| 字段 | 值 |
| --- | --- |
| 商品类型 | 插件 |
| 选择插件类型 | 应用模式 |
| 插件代码 GitHub 地址 | `https://github.com/stillwaterguai/wbs-hog`（仓库地址，不是 Pages 地址） |
| 发布范围 | 本人可见 / 当前企业可见 / 公开，按需 |

关键约束：**平台只做部署，不做构建**。它取仓库里的静态产物直接托管，所以 `dist/` 必须提交在仓库中，且每次改完代码都要重新构建并提交：

```bash
npm run build
git add -f dist
git commit -m "build: 更新 dist"
git push origin master
```

然后在商品列表点「发布」。这条路线与第 1–7 节的 Pages 路线互不影响：Pages 走 Actions 构建，商品走仓库里的 `dist/`，两条都能用。
