import { createRouter, publicQuery } from "./middleware";
import { wbsRouter } from "./wbsRouter";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  wbs: wbsRouter,
});

export type AppRouter = typeof appRouter;
