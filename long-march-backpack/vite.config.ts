import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * 本地安全代理守卫：
 * - 未配置密钥时，直接返回 503，前端立即切换本地确定性推演引擎；
 * - 已配置密钥时，/api/llm/status 暴露模型名（不含密钥），实际请求由 server.proxy 转发并注入 Authorization。
 */
function llmGuard(apiKey: string, model: string): Plugin {
  return {
    name: 'llm-local-proxy-guard',
    configureServer(server) {
      server.middlewares.use('/api/llm/status', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ configured: Boolean(apiKey), model }))
      })

      if (!apiKey) {
        server.middlewares.use('/api/llm/chat/completions', (_req, res) => {
          res.statusCode = 503
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(
            JSON.stringify({
              error: { message: 'LLM_API_KEY 未配置，已启用本地确定性推演引擎' },
            }),
          )
        })
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiKey = (env.LLM_API_KEY ?? '').trim()
  const baseUrl = (env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
  const model = (env.LLM_MODEL || 'deepseek-chat').trim()

  return {
    plugins: [react(), tailwindcss(), llmGuard(apiKey, model)],
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: apiKey
        ? {
            '/api/llm': {
              target: baseUrl,
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/api\/llm/, ''),
              configure: (proxy) => {
                proxy.on('proxyReq', (proxyReq) => {
                  proxyReq.setHeader('Authorization', `Bearer ${apiKey}`)
                  proxyReq.setHeader('Content-Type', 'application/json')
                })
              },
            },
          }
        : undefined,
    },
  }
})
