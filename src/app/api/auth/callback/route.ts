import { NextResponse } from "next/server"
import { env } from "@/lib/server/env"
import { exchangeCode, verifyIdToken } from "@/lib/server/google"
import { readSession, withSession } from "@/lib/server/session"

export async function GET(req: Request) {
  const cfg = env()
  const url = new URL(req.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  const session = readSession(req)
  if (!code || !state || !session.state || session.state !== state || !session.verifier) {
    return new NextResponse("Authorization failed", { status: 400 })
  }

  try {
    const token = await exchangeCode(code, session.verifier)
    if (!token.id_token) return new NextResponse("Authorization failed", { status: 500 })
    const user = await verifyIdToken(token.id_token)
    const dest = new URL(cfg.appBaseUrl)
    dest.hash = `access_token=${encodeURIComponent(token.access_token)}&expires_in=${token.expires_in || 3600}${
      token.refresh_token ? `&refresh_token=${encodeURIComponent(token.refresh_token)}` : ""
    }`
    return withSession(NextResponse.redirect(dest), { user })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Authorization failed"
    const status = message === "domain not allowed" || message === "email not verified" ? 403 : 500
    return new NextResponse(message, { status })
  }
}
