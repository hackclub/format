import { NextResponse } from "next/server"
import { fromDataUri, fromUrl } from "@/lib/server/images"
import { requireUser } from "@/lib/server/session"

export const runtime = "nodejs"
export const maxDuration = 60

export async function POST(req: Request) {
  if (!requireUser(req)) return new NextResponse("Unauthorized", { status: 401 })
  const body = (await req.json().catch(() => null)) as { items?: { url?: string; dataUri?: string }[] } | null
  const items = body?.items || []
  if (!items.length) return new NextResponse("No items provided", { status: 400 })
  if (items.length > 20) return new NextResponse("Batch size too large (max 20)", { status: 400 })
  try {
    const assets = []
    for (const item of items) {
      if (item.url) assets.push(await fromUrl(item.url))
      else if (item.dataUri) assets.push(await fromDataUri(item.dataUri))
      else return new NextResponse("No valid input provided", { status: 400 })
    }
    return NextResponse.json({ assets, count: assets.length })
  } catch (err) {
    return new NextResponse(`Failed to process batch: ${err instanceof Error ? err.message : err}`, { status: 500 })
  }
}
