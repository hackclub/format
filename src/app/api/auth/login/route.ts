import { NextResponse } from "next/server"
import { authUrl, oauthPair } from "@/lib/server/google"
import { readSession, withSession } from "@/lib/server/session"

export function GET(req: Request) {
  const { state, verifier, challenge } = oauthPair()
  const session = readSession(req)
  return withSession(NextResponse.redirect(authUrl(state, challenge)), { ...session, state, verifier })
}
