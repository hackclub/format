import { NextResponse } from "next/server"
import { transform } from "@/lib/server/html"
import { requireUser } from "@/lib/server/session"

export const runtime = "nodejs"
export const maxDuration = 60

export async function POST(req: Request) {
  if (!requireUser(req)) return new NextResponse("Unauthorized", { status: 401 })
  const body = (await req.json().catch(() => null)) as { html?: string } | null
  if (!body?.html) return new NextResponse("HTML content required", { status: 400 })
  if (body.html.length > 1_500_000) return new NextResponse("HTML too large", { status: 413 })
  try {
    return NextResponse.json(await transform(body.html))
  } catch (err) {
    return new NextResponse(`Failed to transform HTML: ${err instanceof Error ? err.message : err}`, { status: 500 })
  }
}
