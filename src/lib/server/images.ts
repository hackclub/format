import { createHash } from "crypto"
import { lookup } from "dns/promises"
import https from "https"
import { BlockList, isIP } from "net"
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
blocked.addSubnet("192.0.0.0", 24)
blocked.addSubnet("192.0.2.0", 24)
blocked.addSubnet("192.168.0.0", 16)
blocked.addSubnet("198.18.0.0", 15)
blocked.addSubnet("198.51.100.0", 24)
blocked.addSubnet("203.0.113.0", 24)
blocked.addSubnet("224.0.0.0", 4)
blocked.addSubnet("240.0.0.0", 4)
blocked.addAddress("::", "ipv6")
blocked.addAddress("::1", "ipv6")
blocked.addSubnet("fc00::", 7, "ipv6")
blocked.addSubnet("fe80::", 10, "ipv6")
blocked.addSubnet("2001:db8::", 32, "ipv6")
blocked.addSubnet("ff00::", 8, "ipv6")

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

function bareHost(hostname: string) {
  return hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase()
}

function mappedV4(address: string) {
  const dotted = address.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (dotted) return dotted[1]
  const hex = address.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (!hex) return ""
  const hi = Number.parseInt(hex[1], 16)
  const lo = Number.parseInt(hex[2], 16)
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`
}

function isBlocked(address: string) {
  const mapped = mappedV4(address)
  if (mapped) return blocked.check(mapped, "ipv4")
  const family = isIP(address)
  if (family === 4) return blocked.check(address, "ipv4")
  if (family === 6) return blocked.check(address, "ipv6")
  return true
}

async function resolvePublic(url: URL) {
  if (url.protocol !== "https:") throw new Error("only HTTPS URLs are allowed")
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed")
  const host = bareHost(url.hostname)
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "metadata.google.internal" ||
    host === "metadata.google.com"
  ) {
    throw new Error("private hosts are not allowed")
  }
  const literalFamily = isIP(mappedV4(host) || host)
  if (literalFamily !== 0) {
    const address = mappedV4(host) || host
    if (isBlocked(address)) throw new Error("private addresses are not allowed")
    return { address, family: literalFamily === 6 ? 6 : 4 }
  }
  const records = await lookup(host, { all: true, verbatim: true })
  if (records.length === 0) throw new Error("host did not resolve")
  for (const rec of records) {
    if (isBlocked(rec.address)) throw new Error("private addresses are not allowed")
  }
  const chosen = records[0]
  return { address: chosen.address, family: chosen.family === 6 ? 6 : 4 }
}

function fetchPinned(url: URL, address: string, family: number) {
  return new Promise<{ status: number; location: string; data: Buffer; type: string }>((resolve, reject) => {
    // codeql[js/request-forgery] pinned to the address checked in resolvePublic
    const req = https.request(
      {
        method: "GET",
        hostname: bareHost(url.hostname),
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        servername: bareHost(url.hostname),
        agent: false,
        timeout: 15_000,
        headers: {
          Host: url.host,
          "User-Agent": "format.hackclub.com/1.0",
          Accept: "image/*,*/*;q=0.8",
        },
        lookup: ((_hostname, options, callback) => {
          const cb = typeof options === "function" ? options : callback
          const all = typeof options === "object" && options !== null && "all" in options && options.all
          if (all) {
            cb(null, [{ address, family }])
            return
          }
          cb(null, address, family)
        }) as NonNullable<https.RequestOptions["lookup"]>,
      },
      (res) => {
        const status = res.statusCode || 0
        const loc = res.headers.location
        const location = Array.isArray(loc) ? loc[0] || "" : loc || ""
        if (status >= 300 && status < 400) {
          res.resume()
          resolve({ status, location, data: Buffer.alloc(0), type: "" })
          return
        }
        const declared = Number(res.headers["content-length"])
        if (Number.isFinite(declared) && declared > MAX_BYTES) {
          res.destroy()
          req.destroy()
          reject(new Error("file too large"))
          return
        }
        const chunks: Buffer[] = []
        let total = 0
        const fail = (err: Error) => {
          res.destroy()
          req.destroy()
          reject(err)
        }
        res.on("data", (chunk: Buffer) => {
          total += chunk.length
          if (total > MAX_BYTES) {
            fail(new Error("file too large"))
            return
          }
          chunks.push(chunk)
        })
        res.on("error", fail)
        res.on("end", () => {
          const raw = res.headers["content-type"]
          const header = Array.isArray(raw) ? raw[0] : raw || ""
          resolve({ status, location: "", data: Buffer.concat(chunks), type: header.split(";")[0].trim() })
        })
      },
    )
    req.on("timeout", () => req.destroy(new Error("request timed out")))
    req.on("error", reject)
    req.end()
  })
}

async function fetchUrl(target: string, hops = 0): Promise<{ data: Buffer; type: string }> {
  const url = new URL(target)
  const pinned = await resolvePublic(url)
  const res = await fetchPinned(url, pinned.address, pinned.family)
  if (res.status >= 300 && res.status < 400) {
    if (!res.location || hops >= 3) throw new Error("too many redirects")
    return fetchUrl(new URL(res.location, url).toString(), hops + 1)
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
  return { data: res.data, type: res.type }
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
