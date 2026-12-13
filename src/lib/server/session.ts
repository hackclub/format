import { createHmac, timingSafeEqual } from "crypto"
import { NextResponse } from "next/server"
import { env } from "./env"

const COOKIE = "format-session"

export type SessionUser = {
  sub: string
  email: string
  name: string
  picture: string
  hd: string
}

export type Session = {
  user?: SessionUser
  state?: string
  verifier?: string
}

function sign(body: string) {
  return createHmac("sha256", env().sessionSecret).update(body).digest("base64url")
}

export function encodeSession(data: Session) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url")
  return `${body}.${sign(body)}`
}

export function readSession(req: Request): Session {
  const raw = req.headers
    .get("cookie")
    ?.split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
  if (!raw) return {}
  const token = decodeURIComponent(raw)
  const [body, mac] = token.split(".")
  if (!body || !mac) return {}
  const expected = sign(body)
  const a = Buffer.from(mac)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return {}
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString()) as Session
  } catch {
    return {}
  }
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: env().appBaseUrl.startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  }
}

export function withSession(res: NextResponse, data: Session | null) {
  if (!data) {
    res.cookies.set(COOKIE, "", cookieOptions(0))
    return res
  }
  res.cookies.set(COOKIE, encodeSession(data), cookieOptions(12 * 60 * 60))
  return res
}

export function requireUser(req: Request) {
  const session = readSession(req)
  if (!session.user) return null
  return session.user
}
