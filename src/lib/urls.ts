const named: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
}

export function decodeHtmlEntities(value: string) {
  return value.replace(/&(?:#x[\da-fA-F]+|#\d+|[a-zA-Z]+);/g, (entity) => {
    const body = entity.slice(1, -1)
    if (body[0] !== "#") return named[body] ?? entity
    const hex = body[1] === "x" || body[1] === "X"
    const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10)
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
      return entity
    }
    return String.fromCodePoint(code)
  })
}

export function encodeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")
}

function bareHost(hostname: string) {
  return hostname.toLowerCase().replace(/\.$/, "")
}

export function isRehostHost(hostname: string) {
  const host = bareHost(hostname)
  return (
    host === "amazonaws.com" ||
    host.endsWith(".amazonaws.com") ||
    host === "googleusercontent.com" ||
    host.endsWith(".googleusercontent.com") ||
    host === "mail.google.com" ||
    host.endsWith(".mail.google.com") ||
    host === "notion.so" ||
    host.endsWith(".notion.so") ||
    host === "dropbox.com" ||
    host.endsWith(".dropbox.com") ||
    host === "onedrive.com" ||
    host.endsWith(".onedrive.com")
  )
}

export function isGmailHost(hostname: string) {
  const host = bareHost(hostname)
  return host === "mail.google.com" || host.endsWith(".mail.google.com")
}
