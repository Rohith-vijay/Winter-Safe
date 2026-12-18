import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Preload the two Latin fonts the first screen needs (headline + body), so the largest text paints
// without waiting for the CSS to be parsed first. File names are hashed, so they are found in the bundle.
const preloadFonts = () => ({
  name: 'preload-fonts',
  enforce: 'post',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      if (!ctx.bundle) return html
      const want = [/^assets\/fraunces-latin-wght-normal-.*\.woff2$/, /^assets\/inter-latin-wght-normal-.*\.woff2$/]
      const files = Object.keys(ctx.bundle).filter((f) => want.some((re) => re.test(f)))
      return {
        html,
        tags: files.map((f) => ({ tag: 'link', attrs: { rel: 'preload', href: `/${f}`, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head-prepend' })),
      }
    },
  },
})

export default defineConfig({ plugins: [react(), preloadFonts()] })
