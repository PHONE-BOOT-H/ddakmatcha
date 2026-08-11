/**
 * 로컬 확인용 서버. Vercel 배포와 같은 api/live.js 핸들러를 그대로 불러 쓴다.
 *   node build/devserver.mjs [포트]
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.argv[2] || 5173);

if (!process.env.DATA_GO_KR_KEY) {
  const env = await readFile(join(ROOT, "..", ".env"), "utf8").catch(() => "");
  for (const line of env.split(/\r?\n/)) {
    if (line.startsWith("DATA_GO_KR_KEY")) process.env.DATA_GO_KR_KEY = line.split("=")[1].trim();
  }
}

const { default: live } = await import(new URL("../api/live.js", import.meta.url));

const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === "/api/live") {
    const shim = {
      status(c) { res.statusCode = c; return shim },
      setHeader(k, v) { res.setHeader(k, v); return shim },
      json(o) { res.setHeader("content-type", "application/json; charset=utf-8"); res.end(JSON.stringify(o)) },
    };
    try {
      await live({ query: Object.fromEntries(url.searchParams) }, shim);
    } catch (e) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(e) }));
    }
    return;
  }

  const p = url.pathname === "/" ? "/index.html" : url.pathname;
  try {
    const buf = await readFile(join(ROOT, "public", p));
    res.setHeader("content-type", (MIME[extname(p)] || "text/plain") + "; charset=utf-8");
    res.end(buf);
  } catch {
    res.statusCode = 404;
    res.end("not found");
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
