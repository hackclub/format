import { NextResponse } from "next/server"
import { env } from "@/lib/server/env"

export function GET() {
  return NextResponse.json({ cdnBaseUrl: env().r2PublicBase })
}
