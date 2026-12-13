import { createHash } from "crypto"
import { lookup } from "dns/promises"
import { BlockList } from "net"
import sharp from "sharp"
import { env } from "./env"
import { exists, objectKey, publicUrl, upload } from "./r2"

const MAX_BYTES = 8 * 1024 * 1024
const PASSTHROUGH = 1024 * 1024

const blocked = new BlockList()
blocked.addSubnet("0.0.0.0", 8)
blocked.addSubnet("10.0.0.0", 8)
blocked.addSubnet("100.64.0.0", 10)
blocked.addSubnet("127.0.0.0", 8)
blocked.addSubnet("169.254.0.0", 16)
blocked.addSubnet("172.16.0.0", 12)
blocked.addSubnet("192.168.0.0", 16)
blocked.addAddress("::1", "ipv6")
blocked.addSubnet("fc00::", 7, "ipv6")
blocked.addSubnet("fe80::", 10, "ipv6")

export type Asset = {
  url: string
  mime: string
  width: number
  height: number
  bytes: number
  hash: string
  deduped: boolean
  key: string
}

const extOf: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/tiff": ".tiff",
  "image/avif": ".avif",
}

function mimeOf(format?: string) {
  if (format === "jpeg" || format === "jpg") return "image/jpeg"
  if (format === "png") return "image/png"
  if (format === "webp") return "image/webp"
  if (format === "gif") return "image/gif"
  if (format === "tiff") return "image/tiff"
  if (format === "heif") return "image/heif"
  if (format === "avif") return "image/avif"
  return ""
}

async function assertPublic(url: URL) {
  if (url.protocol !== "https:") throw new Error("only HTTPS URLs are allowed")
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed")
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("private hosts are not allowed")
  }
  const records = await lookup(host, { all: true, verbatim: true })
  for (const rec of records) {
    const family = rec.family === 6 ? "ipv6" : "ipv4"
    if (blocked.check(rec.address, family)) throw new Error("private addresses are not allowed")
  }
}

async function fetchUrl(target: string, hops = 0): Promise<{ data: Buffer; type: string }> {
  const url = new URL(target)
  await assertPublic(url)
  const res = await fetch(url, {
    redirect: "manual",
    headers: { "User-Agent": "format.hackclub.com/1.0" },
  })
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location")
    if (!loc || hops >= 3) throw new Error("too many redirects")
    return fetchUrl(new URL(loc, url).toString(), hops + 1)
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (data.length > MAX_BYTES) throw new Error("file too large")
  const type = (res.headers.get("content-type") || "").split(";")[0].trim()
  return { data, type }
}

function parseDataUri(dataUri: string) {
  if (!dataUri.startsWith("data:")) throw new Error("invalid data URI")
  const comma = dataUri.indexOf(",")
  if (comma < 0) throw new Error("invalid data URI")
  const header = dataUri.slice(5, comma)
  const payload = dataUri.slice(comma + 1)
  const parts = header.split(";")
  const type = parts[0] || "text/plain"
  const data = parts.includes("base64")
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload))
  if (data.length > MAX_BYTES) throw new Error("file too large")
  return { data, type }
}

async function reallyTransparent(data: Buffer) {
  const meta = await sharp(data, { failOn: "none" }).metadata()
  if (!meta.hasAlpha) return false
  const stats = await sharp(data, { failOn: "none" }).stats()
  const alpha = stats.channels[stats.channels.length - 1]
  return alpha.min < 255
}

async function process(data: Buffer, contentType: string) {
  const meta = await sharp(data, { failOn: "none" }).metadata()
  const detected = mimeOf(meta.format)
  if (!detected) throw new Error(`not an image (${contentType || "unknown"})`)
  const type = detected || contentType

  if (data.length <= PASSTHROUGH) {
    return {
      data,
      contentType: type,
      width: meta.width || 0,
      height: meta.height || 0,
    }
  }

  const cfg = env()
  let pipeline = sharp(data, { failOn: "none" }).rotate()
  if ((meta.width || 0) > cfg.maxW || (meta.height || 0) > cfg.maxH) {
    pipeline = pipeline.resize({
      width: cfg.maxW,
      height: cfg.maxH,
      fit: "inside",
      withoutEnlargement: true,
    })
  }

  const transparent = await reallyTransparent(data)
  const jpeg = type === "image/jpeg" || !transparent

  const out = jpeg
    ? await pipeline.jpeg({ quality: cfg.jpegQuality, progressive: cfg.jpegProgressive, mozjpeg: true }).toBuffer()
    : await (cfg.pngStrip ? pipeline : pipeline.withMetadata()).png().toBuffer()
  const finalMeta = await sharp(out).metadata()
  return {
    data: out,
    contentType: jpeg ? "image/jpeg" : "image/png",
    width: finalMeta.width || 0,
    height: finalMeta.height || 0,
  }
}

async function store(data: Buffer, contentType: string): Promise<Asset> {
  const processed = await process(data, contentType)
  const ext = extOf[processed.contentType] || ".jpg"
  const key = objectKey(processed.data, ext)
  const hash = createHash("sha256").update(processed.data).digest("hex")
  const deduped = await exists(key)
  const url = deduped ? publicUrl(key) : await upload(key, processed.data, processed.contentType)
  return {
    url,
    mime: processed.contentType,
    width: processed.width,
    height: processed.height,
    bytes: processed.data.length,
    hash: `sha256:${hash}`,
    deduped,
    key,
  }
}

export async function fromUrl(url: string) {
  const fetched = await fetchUrl(url)
  return store(fetched.data, fetched.type)
}

export async function fromDataUri(dataUri: string) {
  const parsed = parseDataUri(dataUri)
  return store(parsed.data, parsed.type)
}

export async function fromBytes(data: Buffer, contentType: string) {
  if (data.length > MAX_BYTES) throw new Error("file too large")
  return store(data, contentType)
}
