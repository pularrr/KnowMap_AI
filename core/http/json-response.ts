/** Turns accidental HTML/framework error pages into an actionable API error.
 * Deliberately does not include response text: it can contain server internals. */
export async function readJsonResponse<T>(response: Response, serviceName: string): Promise<T> {
  const text = await response.text();
  try { return JSON.parse(text) as T; }
  catch {
    const kind = response.headers.get("content-type")?.includes("text/html") ? "HTML" : "非 JSON";
    throw new Error(`${serviceName}返回了 ${kind} 响应（HTTP ${response.status}）。请确认当前页面由本项目的 Next.js 服务打开，并查看开发服务终端中的路由错误。`);
  }
}
