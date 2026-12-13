function num(name: string, fallback: number) {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function flag(name: string, fallback: boolean) {
  const v = process.env[name]
  if (v == null || v === "") return fallback
  return v === "true" || v === "1"
}

export function env() {
  const required = [
    "APP_BASE_URL",
    "SESSION_SECRET",
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
    "R2_PUBLIC_BASE_URL",
    "R2_S3_ENDPOINT",
  ] as const
  for (const key of required) {
    if (!process.env[key]) throw new Error(`missing ${key}`)
  }
  return {
    appBaseUrl: process.env.APP_BASE_URL!.replace(/\/$/, ""),
    sessionSecret: process.env.SESSION_SECRET!,
    googleClientId: process.env.GOOGLE_OAUTH_CLIENT_ID!,
    googleClientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
    allowedDomains: (process.env.ALLOWED_DOMAINS || "hackclub.com")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    maxW: num("MAX_IMAGE_W", 3840),
    maxH: num("MAX_IMAGE_H", 3840),
    jpegQuality: num("JPEG_QUALITY", 90),
    jpegProgressive: flag("JPEG_PROGRESSIVE", true),
    pngStrip: flag("PNG_STRIP", true),
    r2Key: process.env.R2_ACCESS_KEY_ID!,
    r2Secret: process.env.R2_SECRET_ACCESS_KEY!,
    r2Bucket: process.env.R2_BUCKET!,
    r2PublicBase: process.env.R2_PUBLIC_BASE_URL!.replace(/\/$/, ""),
    r2Endpoint: process.env.R2_S3_ENDPOINT!,
  }
}
