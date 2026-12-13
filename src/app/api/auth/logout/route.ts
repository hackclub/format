import { NextResponse } from "next/server"
import { withSession } from "@/lib/server/session"

export function POST() {
  return withSession(NextResponse.json({ message: "logged out" }), null)
}
