/**
 * 从 server/.env 加载环境变量。
 * 必须作为 index.js 的第一个 import，确保 database.js 等模块
 * 在被求值前就能读到 PORT / DB_PATH / DEEPSEEK_API_KEY。
 */
import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '.env'), quiet: true })
