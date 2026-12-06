import { Hono } from "hono";

export interface ApiEnv {
  Variables: { requestId: string };
}
// RED stub
export function createApp(opts: object = {}) {
  void opts;
  return new Hono<ApiEnv>();
}
