import process from "node:process"
import type { VitePWAOptions } from "vite-plugin-pwa"
import { VitePWA } from "vite-plugin-pwa"

const pwaOption: Partial<VitePWAOptions> = {
  registerType: "prompt",
  includeAssets: ["icon.svg", "apple-touch-icon.png"],
  filename: "swx.js",
  manifest: {
    name: "京漫跨境沙龙",
    short_name: "京漫跨境沙龙",
    description: "汇集跨境电商资讯、政策动态和开店实用工具",
    theme_color: "#101417",
    background_color: "#101417",
    icons: [
      {
        src: "pwa-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  },
  workbox: {
    // Pages在返回HTML时注入统计脚本；切换缓存名称，让旧客户端重新缓存带统计的页面。
    cacheId: "jingman-web-analytics",
    navigateFallbackDenylist: [/^\/api/],
    // sw.js 是旧版本的自销毁 SW，必须始终从网络获取，不能被预缓存
    globIgnores: ["**/sw.js"],
  },
  devOptions: {
    enabled: process.env.SW_DEV === "true",
    type: "module",
    navigateFallback: "index.html",
  },
}

export default function pwa() {
  return VitePWA(pwaOption)
}
