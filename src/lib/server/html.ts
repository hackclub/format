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
  if (src.startsWith("data:")) return true
  if (src.startsWith("blob:")) return false
  let url: URL
  try {
    url = new URL(src)
  } catch {
    return false
  }
  if (url.protocol !== "https:") return true
  const host = url.host
  if (
    host.includes("amazonaws.com") ||
    host.includes("googleusercontent.com") ||
    host.includes("mail.google.com") ||
    host.includes("notion.so") ||
    host.includes("dropbox.com") ||
    host.includes("onedrive.com")
  ) {
    return true
  }
  const q = url.search
  return ["Expires=", "expires=", "X-Amz-", "sig=", "token="].some((bit) => q.includes(bit))
}

function gmailImage(tag: string, src: string) {
  let next = tag.replace(/src=["'][^"']+["']/, `src="${src}"`)
  if (!next.includes("alt=")) next = next.replace(">", ` alt="">`)
  const style = `style="max-width:100%;height:auto;display:block;"`
  if (next.includes("style=")) next = next.replace(/style=["'][^"']*["']/, style)
  else next = next.replace(">", ` ${style}>`)
  return next
}

function cleanUrl(value: string) {
  if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value)) return `mailto:${value}`
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return value
  }
  if (url.protocol === "mailto:") return value
  if (url.protocol === "http:") url.protocol = "https:"
  for (const key of tracking) url.searchParams.delete(key)
  return url.toString()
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

  html = html.replace(/<a([^>]*?)>/g, (match) =>
    match.includes("style=") ? match : match.replace(">", ` style="color: rgb(17, 85, 204);">`),
  )
  return html
}

export async function transform(html: string) {
  const messages: string[] = []
  let imagesProcessed = 0
  let imagesRehosted = 0
  const host = cdnHost()
  const tags = html.match(/<img[^>]*src=["'][^"']+["'][^>]*>/g) || []
  imagesProcessed = tags.length

  for (const tag of tags) {
    const src = tag.match(/src=["']([^"']+)["']/)?.[1]
    if (!src) continue
    if (host) {
      try {
        if (new URL(src).host === host) continue
      } catch {
        /* relative or data urls fall through */
      }
    }
    if (src.startsWith("blob:")) {
      messages.push("Gmail draft detected - Use the image button to upload images for rehosting")
      continue
    }
    if (src.includes("mail.google.com") && src.includes("attid=")) {
      messages.push("Gmail attachment detected - Use the image button in the toolbar to upload images manually for rehosting")
      continue
    }
    if (!shouldRehost(src)) continue
    try {
      const asset = src.startsWith("data:") ? await fromDataUri(src) : await fromUrl(src)
      const clip = src.slice(0, 50)
      messages.push(asset.deduped ? `Image deduplicated: ${asset.url}` : `Image rehosted: ${clip} -> ${asset.url}`)
      html = html.replace(tag, gmailImage(tag, asset.url))
      imagesRehosted++
    } catch (err) {
      messages.push(`Failed to rehost image ${src.slice(0, 50)}: ${err instanceof Error ? err.message : err}`)
    }
  }

  const scripts = html.match(/<script[^>]*>[\s\S]*?<\/script>/g) || []
  html = html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "")
  const styles = html.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []
  html = html.replace(/<style[^>]*>[\s\S]*?<\/style>/g, "")
  html = toGmail(html)
  html = html.replace(/\s+on\w+="[^"]*"/g, "")
  html = html.replace(/href="javascript:[^"]*"/g, `href="#"`)
  html = html.replace(/\s+class="([^"]*)"/g, (match) => (match.includes(`class="gmail_`) ? match : ""))
  html = html.replace(/\s+id="[^"]*"/g, "")
  html = html.replace(/<a[^>]*href="([^"]+)"[^>]*>/g, (match, href: string) =>
    match.replace(`href="${href}"`, `href="${cleanUrl(href)}"`),
  )

  return {
    html,
    messages,
    stats: {
      images_processed: imagesProcessed,
      images_rehosted: imagesRehosted,
      styles_removed: styles.length,
      scripts_removed: scripts.length,
    },
  }
}
