# legacy —— 旧版独立应用存档

这里放的是本仓库改造前的形态，**不参与构建、不被 `tsconfig` / ESLint / Vite 引用**，仅作历史参考。

| 路径 | 是什么 |
| --- | --- |
| `api/` | Hono + tRPC 后端（`boot.ts`、`wbsRouter.ts`、日志与请求上下文中间件） |
| `db/` | Drizzle ORM schema、seed 与关联定义（MySQL） |
| `contracts/` | 前后端共享的类型与错误码 |
| `drizzle.config.ts` | Drizzle Kit 配置 |
| `tsconfig.server.json` | 后端 TS 配置 |
| `webpack.config.mjs` | 旧构建：webpack 5 + `@lark-opdev/block-bitable-webpack-utils`，产出「数据表视图插件」包 |
| `scripts/upload.mjs` | 调用 `opdev upload` 上传代码包 |
| `app.json` | 旧应用的 `appId` 占位（当时为空） |

## 为什么放弃

旧路线是「数据表视图插件」：需要在飞书开放平台创建企业自建应用、拿到 App ID 与 BlockTypeID、申请 `bitable:app` 用户身份权限、用 `opdev upload` 上传代码包、再走管理员审核。链路长、强依赖企业应用与审核，也不适合用 GitHub 仓库直接迭代。

当前路线见仓库根目录 `README.md`：静态站点托管在 GitHub Pages，多维表格用「自定义插件 → 服务地址」加载，数据读写走 `@lark-base-open/js-sdk`，随 `git push` 自动更新。

如需恢复旧形态：这些文件引用了 `@hono/*`、`@trpc/*`、`drizzle-orm`、`mysql2`、`@lark-opdev/*` 等已从 `package.json` 移除的依赖，需要自行装回并恢复 webpack 构建脚本。
