/**
 * Vercel-style serverless function: POST /api/parse-raffle
 * Set XAI_API_KEY (and optionally XAI_MODEL) in the host's server environment,
 * never with a VITE_ prefix. See docs/grok-parser.md.
 */
import { handleParseRaffle } from "../server/handler.ts"

function clientIp(request: Request): string {
  const real = request.headers.get("x-real-ip")
  if (real) return real.trim()
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
}

export function POST(request: Request): Promise<Response> {
  return handleParseRaffle(request, { ip: clientIp(request) })
}

export function OPTIONS(request: Request): Promise<Response> {
  return handleParseRaffle(request, { ip: clientIp(request) })
}
