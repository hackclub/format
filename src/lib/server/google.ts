import { createHash, randomBytes } from "crypto"
import { env } from "./env"

const SCOPES = ["openid", "profile", "email", "https://www.googleapis.com/auth/gmail.readonly"]

export function oauthPair() {
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  const state = randomBytes(32).toString("base64url")
  return { verifier, challenge, state }
}

export function authUrl(state: string, challenge: string) {
  const cfg = env()
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.searchParams.set("client_id", cfg.googleClientId)
  url.searchParams.set("redirect_uri", `${cfg.appBaseUrl}/api/auth/callback`)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("scope", SCOPES.join(" "))
  url.searchParams.set("state", state)
  url.searchParams.set("code_challenge", challenge)
  url.searchParams.set("code_challenge_method", "S256")
  url.searchParams.set("access_type", "offline")
  url.searchParams.set("prompt", "consent")
  if (cfg.allowedDomains[0]) url.searchParams.set("hd", cfg.allowedDomains[0])
  return url.toString()
}

type GoogleToken = {
  access_token: string
  refresh_token?: string
  expires_in?: number
  id_token?: string
}

export async function exchangeCode(code: string, verifier: string) {
  const cfg = env()
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.googleClientId,
      client_secret: cfg.googleClientSecret,
      redirect_uri: `${cfg.appBaseUrl}/api/auth/callback`,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  })
  if (!res.ok) throw new Error(`token exchange failed (${res.status})`)
  return (await res.json()) as GoogleToken
}

export async function verifyIdToken(idToken: string) {
  const cfg = env()
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`)
  if (!res.ok) throw new Error("invalid id token")
  const claims = (await res.json()) as {
    aud?: string
    email?: string
    email_verified?: string | boolean
    sub?: string
    name?: string
    picture?: string
    hd?: string
  }
  if (claims.aud !== cfg.googleClientId) throw new Error("token audience mismatch")
  if (claims.email_verified !== true && claims.email_verified !== "true") throw new Error("email not verified")
  const hd = (claims.hd || "").toLowerCase()
  if (!hd || !cfg.allowedDomains.includes(hd)) throw new Error("domain not allowed")
  return {
    sub: claims.sub || "",
    email: claims.email || "",
    name: claims.name || "",
    picture: claims.picture || "",
    hd,
  }
}
