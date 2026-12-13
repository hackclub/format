import { createHash } from "crypto"
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { env } from "./env"

const alphabet = "abcdefghijklmnopqrstuvwxyz234567"

function base32(bytes: Buffer) {
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31]
  return out
}

export function objectKey(data: Buffer, ext: string) {
  const key = base32(createHash("sha256").update(data).digest()).slice(0, 26)
  return `${key.slice(0, 2)}/${key.slice(2)}${ext}`
}

export function publicUrl(key: string) {
  return `${env().r2PublicBase}/${key}`
}

function client() {
  const cfg = env()
  return new S3Client({
    region: "auto",
    endpoint: cfg.r2Endpoint,
    credentials: { accessKeyId: cfg.r2Key, secretAccessKey: cfg.r2Secret },
  })
}

export async function exists(key: string) {
  try {
    await client().send(new HeadObjectCommand({ Bucket: env().r2Bucket, Key: key }))
    return true
  } catch {
    return false
  }
}

export async function upload(key: string, body: Buffer, contentType: string) {
  await client().send(
    new PutObjectCommand({
      Bucket: env().r2Bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  )
  return publicUrl(key)
}
