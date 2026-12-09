/**
 * Cloudflare Pages 等只会在仓库根目录执行 npm ci，
 * 不会自动安装 client/ 的依赖；这里在构建前补装。
 *
 * 本地已有 client/node_modules 时直接跳过。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT = path.join(ROOT, 'client')
const VITE_PKG = path.join(CLIENT, 'node_modules', 'vite', 'package.json')

if (fs.existsSync(VITE_PKG)) {
  console.log('[build] client dependencies already installed')
} else {
  console.log('[build] client/node_modules missing, running npm ci --include=dev in client/ ...')
  execSync('npm ci --include=dev --no-audit --no-fund', {
    cwd: CLIENT,
    stdio: 'inherit',
  })
  if (!fs.existsSync(VITE_PKG)) {
    throw new Error('client dependencies install failed: vite not found')
  }
}
