# format.hackclub.com

Paste rich text, clean it into Gmail-safe HTML, and rehost images on Cloudflare R2.

Sign in with a Google account on an allowed domain. Paste, then copy. Images over 1MB are resized to `MAX_IMAGE_W` / `MAX_IMAGE_H` and saved as JPEG, unless they actually use transparency, in which case they stay PNG.

```bash
bun install
bun dev
```

The OAuth redirect is `$APP_BASE_URL/api/auth/callback`. Environment variables are listed in `.env.example`.
