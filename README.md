# 序 WBS · 飞书多维表格自定义插件

把多维表格里的「WBS 任务表 + 日程表」渲染成可交互的 WBS 时间轴：层级展开、多段日程、拖拽排期、依赖连线、里程碑、CSV 导出。新增、编辑、删除与拖拽结果都写回原记录。

部署方式是**「GitHub 仓库 → GitHub Actions 自动构建 → GitHub Pages 静态托管 → 飞书多维表格自定义插件填服务地址」**：源码推上去即上线，飞书侧不需要 `opdev upload`、不需要 App ID / App Secret、不需要走插件审核。

---

## 一、运行原理

| 环节 | 做法 |
| --- | --- |
| 托管 | GitHub Actions 在每次 push 到 `master` 时执行 `npm ci && npm run build`，把 `dist/` 发布到 GitHub Pages |
| 接入 | 多维表格 → 右上角「多维表格插件」→「自定义插件」→ 新增插件，服务地址填 Pages 地址 |
| 数据 | 页面在 iframe 中通过官方 `@lark-base-open/js-sdk` 与多维表格主端通信，以**当前登录用户身份**读写**当前打开的 Base** |
| 演示 | 直接在浏览器打开（非 iframe）时进入演示模式，数据只写 localStorage，不触碰任何 Base |

因为是「服务地址」型自定义插件，插件不经过飞书服务器打包，也不需要申请 `bitable:app` 权限：能否读写完全取决于当前账号在这张 Base 上的权限。

## 二、目录结构

```
.
├─ .github/workflows/deploy-pages.yml   # push → 构建 → 发布 GitHub Pages
├─ index.html                           # Vite 入口
├─ vite.config.ts                       # base: "./"，适配 /<repo>/ 子路径
├─ src/
│  ├─ main.tsx  App.tsx
│  ├─ pages/          Home.tsx（工作台页面）、Home.css
│  ├─ components/     TimelineWorkspace / TaskEditor / ScheduleEditor / DataSourcePanel
│  │  └─ ui/          只保留实际用到的 8 个 shadcn 组件（button、dialog、dropdown-menu、
│  │                  input、label、popover、switch、textarea）
│  ├─ data/
│  │  ├─ runtime.ts       运行环境判定（iframe / ?runtime= 参数）
│  │  ├─ feishu.ts        飞书数据源：字段映射、分页读取、写回、记录变更订阅
│  │  ├─ demo.ts          浏览器演示数据源
│  │  ├─ mapping.ts       中文字段名自动匹配与校验
│  │  ├─ useWorkspace.ts  数据源状态机（乐观更新 + 失败回滚）
│  │  └─ types.ts
│  └─ lib/            wbs.ts（层级/编码/依赖）、date.ts、export.ts、logger.ts
├─ public/            图标、manifest、.nojekyll
├─ docs/
│  ├─ DEPLOY.md       截图级部署步骤与排错
│  └─ screenshots/    桌面与移动端验收截图
└─ legacy/            旧版独立应用（Hono + tRPC + MySQL + opdev webpack 上传），仅存档不参与构建
```

与改造前相比：

- 插件源码从 `app/` 提升到仓库根目录，`dist/` 就是可直接托管的站点；
- 删除 webpack / `@lark-opdev/*` / VitePWA 依赖与 service worker（避免 iframe 里缓存旧版本），改用纯 Vite 构建；
- 数据层从 `@lark-opdev/block-bitable-api`（数据表视图插件协议）迁移到 `@lark-base-open/js-sdk`（自定义插件协议）；
- 旧后端（`api/`、`db/`、`contracts/`、drizzle、tRPC、MySQL）整体归档到 `legacy/`，不再进入构建；
- 清理了 45 个未被引用的 shadcn 组件与 20 余个依赖。

## 三、部署

完整步骤见 [`docs/DEPLOY.md`](docs/DEPLOY.md)，最短路径：

1. **仓库**：代码推到 GitHub（默认分支 `master`）。
2. **开启 Pages**：仓库 Settings → Pages → Build and deployment → Source 选 **GitHub Actions**（本仓库已完成，站点 `https://stillwaterguai.github.io/wbs-hog/`）。
3. **触发构建**：push 到 `master`，或 Actions 里手动运行 `Deploy plugin to GitHub Pages`。
4. **拿到地址**：`https://<用户名>.github.io/<仓库名>/`（本项目即 `https://stillwaterguai.github.io/wbs-hog/`）。
5. **接入飞书**：多维表格 → 右上角「多维表格插件」→ 底部「自定义插件」→「+ 新增插件」→ 插件名称填「序 WBS」，服务地址填第 4 步地址 → 确定。
6. **首次配置**：打开插件，在「数据源」里选择任务表、日程表，核对字段映射后保存。

之后每次 `git push`，GitHub Actions 会重新构建发布，飞书里的插件刷新即用最新版本。

## 四、表结构

建议两张表：`WBS 任务`、`日程`。插件按中文字段名自动匹配，也可在「数据源」面板手动改映射。

### WBS 任务表

| 字段 | 类型 | 必需 | 说明 |
| --- | --- | --- | --- |
| 任务名称 | 文本 | 是 | 工作包名称 |
| 上级任务 | 关联（本表） | 是 | 顶层任务留空 |
| WBS 编码 | 文本 | 否 | 不映射时按记录顺序生成 |
| 前置任务 | 关联（本表） | 否 | 完成—开始依赖 |
| 负责人 | 文本 | 否 | 姓名或显示名 |
| 状态 | 单选或文本 | 否 | `未开始`、`进行中`、`已完成`、`有风险` |
| 进度 | 数字 | 否 | 0–100，父级按子项工作日加权汇总 |
| 交付物 | 文本 | 否 | WBS 字典内容 |
| 验收标准 | 文本 | 否 | WBS 字典内容 |
| 展开状态 | 复选框 | 否 | 控制层级展开／收起 |
| 排序 | 数字 | 否 | 同级显示顺序 |

### 日程表

| 字段 | 类型 | 必需 | 说明 |
| --- | --- | --- | --- |
| 日程名称 | 文本 | 是 | 一段日程或里程碑名称 |
| 所属任务 | 关联 `WBS 任务` | 是 | 关联到任务表 |
| 开始日期 | 日期 | 是 | |
| 结束日期 | 日期 | 是 | 里程碑可与开始日期相同 |
| 日程类型 | 单选或文本 | 否 | `计划`、`实际`、`里程碑` |
| 颜色 | 单选或文本 | 否 | `青柠`、`炭黑`、`灰绿`、`陶土`、`雾蓝` |
| 备注 | 文本 | 否 | |
| 排序 | 数字 | 否 | 同一任务内的日程顺序 |

映射了单选字段时，选项必须事先建好，插件不会修改字段结构；缺选项、类型不符或权限不足会给出明确报错。

## 五、本地开发与验证

```bash
npm install
npm run dev        # http://localhost:3000  默认演示模式
npm run check      # tsc -b
npm test           # vitest
npm run lint
npm run build      # 产物在 dist/
npm run preview    # 预览构建产物 http://localhost:4173
```

- 强制切换运行环境：`?runtime=demo` / `?runtime=feishu`。
- 在飞书里联调本地代码：桌面客户端可以直接把服务地址临时填成 `http://localhost:3000`（localhost 被视为可信来源）；换成局域网 IP 或 http 域名会被混合内容拦截，此时用内网穿透（如 `cloudflared tunnel --url http://localhost:3000`）拿一个 https 地址再填。

## 六、上架到插件市场（商品发布）

除了自用的「自定义插件 + 服务地址」，同一份代码也可以作为**商品**上架到飞书多维表格开发者中心，由飞书自己托管运行，不需要填服务地址。

已实测通过的配置：

- 商品类型选 **插件**，插件类型 **应用模式**；
- 「插件代码 GitHub 地址」填 **仓库地址**（不是 Pages 地址）：`https://github.com/stillwaterguai/wbs-hog`。填站点地址会报 `deploy failed: Only GitHub repositories are supported`；
- **平台不会替你构建**，它直接取仓库里的静态产物部署。所以 `dist/` 必须保持提交在仓库里（`.gitignore` 里的 `dist/` 对已跟踪文件不生效），否则报「插件部署失败，请检查仓库内容后重试」。

因此每次改完代码，上架前固定做一遍：

```bash
npm run build
git add -f dist
git commit -m "build: 更新 dist"
git push origin master
```

然后在开发者中心对该商品点「发布」。`dist/index.html` 用的是相对路径（`base: "./"`），放在任何子路径下都能加载。

## 七、边界与注意事项

- **访问可达性**：`*.github.io` 在部分企业网络或中国大陆网络下不稳定，插件可能白屏或加载慢。生产使用建议绑定自定义域名 + CDN，或把 `dist/` 托管到企业内静态服务器，服务地址仍然可用。
- **缓存**：Pages 有 CDN 缓存，发布后若仍是旧界面，强制刷新（Ctrl/Cmd + Shift + R）或等待几分钟。
- **私有仓库**：GitHub Pages 对私有仓库需要付费计划；不想付费就把仓库设为 public（本项目不含任何密钥）。
- **服务地址要求**：生产环境必须是 https，且能被浏览器直接打开；路径要带尾斜杠，例如 `https://user.github.io/wbs-hog/`。桌面端本地联调可临时用 `http://localhost:3000`。
- **权限**：添加插件需要当前用户对这张多维表格有可编辑或可管理权限；开启高级权限时仅可管理者能添加。
- **数据面**：页面只通过官方 SDK 与飞书主端通信，不经过任何第三方服务器；仓库里没有 token，也不该放 token。

## 八、旧方案存档

`legacy/` 保留了改造前的独立应用形态：Hono + tRPC + Drizzle/MySQL 后端、webpack + `@lark-opdev/cli` 上传的「数据表视图插件」配置（`app.json`、`scripts/upload.mjs`）。它需要企业自建应用、BlockTypeID 与管理员审核，与本仓库当前的「GitHub Pages + 服务地址」路线不兼容，仅作历史参考，不参与构建。
