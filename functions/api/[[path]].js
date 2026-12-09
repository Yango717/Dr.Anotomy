/**
 * Cloudflare Pages Function：/api/* 反向代理到独立 Node 后端。
 *
 * 需要给 Pages 项目配置环境变量 BACKEND_URL（例如 https://anatomy-api.onrender.com）。
 * 如果前端在构建时设置了 VITE_API_BASE 直连后端，这个代理不会被使用。
 */
export async function onRequest({ request, env }) {
  const backend = String(env.BACKEND_URL || '').replace(/\/+$/, '')
  if (!backend) {
    return json(503, { message: 'BACKEND_URL 未配置：请在 Pages 环境变量中填写后端地址' })
  }

  const url = new URL(request.url)
  const target = `${backend}${url.pathname}${url.search}`
  const headers = new Headers(request.headers)
  headers.delete('host')

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  }
  if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)

  try {
    const upstream = await fetch(target, { ...init, signal: controller.signal })
    const responseHeaders = new Headers(upstream.headers)
    // 让 Cloudflare 重新处理编码/长度，避免代理后响应头不一致
    for (const name of ['content-encoding', 'content-length', 'transfer-encoding']) {
      responseHeaders.delete(name)
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    })
  } catch (err) {
    return json(502, { message: `后端连接失败：${err.message || 'unknown error'}` })
  } finally {
    clearTimeout(timer)
  }
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}
