import { NextResponse } from "next/server"
import { requireUser } from "@/lib/server/session"

export function GET(req: Request) {
  const user = requireUser(req)
  if (!user) return new NextResponse("Unauthorized", { status: 401 })
  return NextResponse.json(user)
}
