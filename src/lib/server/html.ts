import sanitizeHtml from "sanitize-html"
import { decodeHtmlEntities, encodeAttr, isGmailHost, isRehostHost } from "../urls"
import { env } from "./env"
import { fromDataUri, fromUrl } from "./images"

const paragraph =
  `style="color: rgb(34, 34, 34); font-family: Arial, Helvetica, sans-serif; font-size: small; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"`

const headingBase =
  "color: rgb(34, 34, 34); font-family: Arial, Helvetica, sans-serif; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"

const tracking = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"]

function cdnHost() {
  try {
    return new URL(env().r2PublicBase).host
  } catch {
    return ""
  }
}

function shouldRehost(src: string) {
  const decoded = decodeHtmlEntities(src)
  if (decoded.startsWith("data:")) return true
  if (decoded.startsWith("blob:")) return false
  let url: URL
  try {
    url = new URL(decoded)
  } catch {
    return false
  }
  if (url.protocol !== "https:") return true
  if (isRehostHost(url.hostname)) return true
  const q = url.search
  return ["Expires=", "expires=", "X-Amz-", "sig=", "token="].some((bit) => q.includes(bit))
}

function isGmailAttachment(src: string) {
  let url: URL
  try {
    url = new URL(decodeHtmlEntities(src))
  } catch {
    return false
  }
  if (url.protocol !== "https:") return false
  if (!isGmailHost(url.hostname)) return false
  return url.searchParams.has("attid") || url.searchParams.has("realattid")
}

function insertBeforeClose(tag: string, extra: string) {
  const at = tag.lastIndexOf(">")
  if (at < 0) return tag
  return tag.slice(0, at) + extra + tag.slice(at)
}

function gmailImage(tag: string, src: string) {
  let next = tag.replace(/src=["'][^"']*["']/, `src="${encodeAttr(src)}"`)
  if (!next.includes("alt=")) next = insertBeforeClose(next, ` alt=""`)
  const style = `style="max-width:100%;height:auto;display:block;"`
  if (next.includes("style=")) next = next.replace(/style=["'][^"']*["']/, style)
  else next = insertBeforeClose(next, ` ${style}`)
  return next
}

function cleanUrl(value: string) {
  const decoded = decodeHtmlEntities(value)
  if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(decoded)) return `mailto:${encodeAttr(decoded)}`
  let url: URL
  try {
    url = new URL(decoded)
  } catch {
    return encodeAttr(decoded)
  }
  if (url.protocol === "mailto:") return encodeAttr(decoded)
  if (url.protocol !== "http:" && url.protocol !== "https:") return "#"
  if (url.protocol === "http:") url.protocol = "https:"
  for (const key of tracking) url.searchParams.delete(key)
  return encodeAttr(url.toString())
}

function toGmail(html: string) {
  html = html.replace(/<p[^>]*>([\s\S]*?)<\/p>/g, (_m, content: string) => {
    if (content === "<br>" || content === "<br/>" || content === "<br />") {
      return `<div ${paragraph}><br></div>`
    }
    return `<div ${paragraph}>${content}</div>`
  })

  html = html.replace(/<div[^>]*>([\s\S]*?)<\/div>/g, (match, content: string) => {
    if (
      match.includes("color: rgb(34, 34, 34)") ||
      match.includes("<ol>") ||
      match.includes("<ul>") ||
      match.includes("<blockquote")
    ) {
      return match
    }
    return `<div ${paragraph}>${content}</div>`
  })

  html = html.replace(/<(h[1-6])[^>]*>([\s\S]*?)<\/h[1-6]>/g, (_m, level: string, content: string) => {
    const fontSize = level === "h1" ? "font-size: large;" : level === "h2" ? "font-size: medium;" : "font-size: small;"
    return `<div style="${headingBase} ${fontSize} font-weight: bold;">${content}</div>`
  })

  html = html.replace(
    /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g,
    `<blockquote class="gmail_quote" style="color: rgb(34, 34, 34); font-family: Arial, Helvetica, sans-serif; font-size: small; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial; margin: 0px 0px 0px 0.8ex; border-left: 1px solid rgb(204, 204, 204); padding-left: 1ex;">$1</blockquote>`,
  )

  html = html.replace(/<a\b[^>]*>/g, (match) =>
    match.includes("style=") ? match : insertBeforeClose(match, ` style="color: rgb(17, 85, 204);"`),
  )
  return html
}

const allowedTags = [...sanitizeHtml.defaults.allowedTags, "img"]

function sanitize(input: string) {
  let scripts = 0
  let styles = 0
  const html = sanitizeHtml(input, {
    allowedTags,
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      a: ["href", "name", "target", "style"],
      img: ["src", "alt", "title", "width", "height", "style"],
      "*": ["style"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https", "data"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    onOpenTag(name) {
      if (name === "script") scripts += 1
      if (name === "style") styles += 1
    },
  })
  return { html, scripts, styles }
}

export async function transform(html: string) {
  const messages: string[] = []
  let imagesProcessed = 0
  let imagesRehosted = 0
  const host = cdnHost()
  const cleaned = sanitize(html)
  html = cleaned.html
  const tags = html.match(/<img[^>]*src=["'][^"']+["'][^>]*>/g) || []
  imagesProcessed = tags.length

  for (const tag of tags) {
    const src = tag.match(/src=["']([^"']+)["']/)?.[1]
    if (!src) continue
    const decoded = decodeHtmlEntities(src)
    if (host) {
      try {
        if (new URL(decoded).host === host) continue
      } catch {
        /* relative or data urls fall through */
      }
    }
    if (decoded.startsWith("blob:")) {
      messages.push("Gmail draft detected - Use the image button to upload images for rehosting")
      continue
    }
    if (isGmailAttachment(decoded)) {
      messages.push("Gmail attachment detected - Use the image button in the toolbar to upload images manually for rehosting")
      continue
    }
    if (!shouldRehost(decoded)) continue
    try {
      const asset = decoded.startsWith("data:") ? await fromDataUri(decoded) : await fromUrl(decoded)
      const clip = decoded.slice(0, 50)
      messages.push(asset.deduped ? `Image deduplicated: ${asset.url}` : `Image rehosted: ${clip} -> ${asset.url}`)
      html = html.replace(tag, gmailImage(tag, asset.url))
      imagesRehosted++
    } catch (err) {
      messages.push(`Failed to rehost image ${decoded.slice(0, 50)}: ${err instanceof Error ? err.message : err}`)
    }
  }

  html = toGmail(html)
  html = html.replace(/<a[^>]*href="([^"]+)"[^>]*>/g, (match, href: string) =>
    match.replace(`href="${href}"`, `href="${cleanUrl(href)}"`),
  )

  return {
    html,
    messages,
    stats: {
      images_processed: imagesProcessed,
      images_rehosted: imagesRehosted,
      styles_removed: cleaned.styles,
      scripts_removed: cleaned.scripts,
    },
  }
}
