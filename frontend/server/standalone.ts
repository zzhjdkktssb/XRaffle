/**
 * Tiny standalone server for local development or a small VPS:
 *   XAI_API_KEY=... npm run api
 * Listens on 127.0.0.1:8787 by default. Put it behind HTTPS and a reverse proxy
 * for real use, and set TRUST_PROXY=1 only when the proxy sets x-forwarded-for.
 */
import { createServer } from "node:http"
import { handleParseRaffle } from "./handler.ts"

const port = Number(process.env.PORT) || 8787
const host = process.env.HOST || "127.0.0.1"
const trustProxy = process.env.TRUST_PROXY === "1"

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost")
  if (url.pathname !== "/api/parse-raffle") {
    res.writeHead(404, { "content-type": "application/json" }).end('{"ok":false,"error":"not_found"}')
    return
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 8192) {
      res.writeHead(413, { "content-type": "application/json" }).end('{"ok":false,"error":"too_large"}')
      req.destroy()
      return
    }
    chunks.push(chunk)
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(name, value)
  }
  const forwarded = trustProxy ? headers.get("x-forwarded-for")?.split(",")[0]?.trim() : undefined
  const ip = forwarded || req.socket.remoteAddress || "unknown"
  const method = req.method || "GET"
  const request = new Request(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks) })
  const response = await handleParseRaffle(request, { ip })
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
})

server.listen(port, host, () => {
  console.log(`parse-raffle API on http://${host}:${port}/api/parse-raffle (key ${process.env.XAI_API_KEY ? "set" : "NOT set"})`)
})
