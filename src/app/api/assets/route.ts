import { NextResponse } from "next/server"
import { fromBytes, fromDataUri, fromUrl } from "@/lib/server/images"
import { requireUser } from "@/lib/server/session"

export const runtime = "nodejs"
export const maxDuration = 60

export async function POST(req: Request) {
  if (!requireUser(req)) return new NextResponse("Unauthorized", { status: 401 })
  try {
    const type = req.headers.get("content-type") || ""
    if (type.includes("multipart/form-data")) {
      const form = await req.formData()
      const file = form.get("file")
      if (!(file instanceof File)) return new NextResponse("No file provided", { status: 400 })
      const asset = await fromBytes(Buffer.from(await file.arrayBuffer()), file.type)
      return NextResponse.json(asset)
    }
    const body = (await req.json()) as { url?: string; dataUri?: string }
    const asset = body.url
      ? await fromUrl(body.url)
      : body.dataUri
        ? await fromDataUri(body.dataUri)
        : null
    if (!asset) return new NextResponse("Either 'url' or 'dataUri' must be provided", { status: 400 })
    return NextResponse.json(asset)
  } catch (err) {
    return new NextResponse(`Failed to process image: ${err instanceof Error ? err.message : err}`, { status: 500 })
  }
}
