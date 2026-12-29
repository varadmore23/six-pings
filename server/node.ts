import type { IncomingMessage, ServerResponse } from "node:http";

/** Lets a standard request handler run behind Node's own web server. */
export function toNode(api: (req: Request) => Promise<Response>) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) if ((size += (chunk as Buffer).length) <= 10_000) chunks.push(chunk as Buffer);
    const method = req.method ?? "GET";
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const path = (req as { originalUrl?: string }).originalUrl ?? req.url ?? "/";
    const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks);
    const answer = await api(new Request(new URL(path, "http://localhost"), { method, headers, body }));
    res.statusCode = answer.status;
    answer.headers.forEach((v, k) => res.setHeader(k, v));
    res.end(Buffer.from(await answer.arrayBuffer()));
  };
}
