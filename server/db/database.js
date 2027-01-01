import initSqlJs from 'sql.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// 本地默认 server/db/anatomy.db；云主机可把持久磁盘挂到任意路径并设置 DB_PATH
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'anatomy.db')

/**
 * 初始化 sql.js 数据库
 * 如果存在持久化文件则加载，否则创建新库并建表
 */
export async function initDB() {
  const SQL = await initSqlJs()

  // 确保数据库所在目录存在（云主机挂载磁盘/首次启动）
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })

  let db
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH)
    db = new SQL.Database(buffer)
  } else {
    db = new SQL.Database()
  }

  // 建表
  db.run(`
    CREATE TABLE IF NOT EXISTS unit_progress (
      unit_id    TEXT PRIMARY KEY,
      phase      TEXT NOT NULL DEFAULT 'flashcard',
      flashcard_done INTEGER DEFAULT 0,
      atlas_done     INTEGER DEFAULT 0,
      quiz_score     REAL,
      error_count    INTEGER DEFAULT 0,
      updated_at     TEXT DEFAULT (datetime('now'))
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      learner_id TEXT NOT NULL DEFAULT 'anonymous',
      unit_id    TEXT NOT NULL,
      question_id TEXT NOT NULL,
      user_answer  TEXT,
      correct      INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now'))
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS error_book (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      learner_id   TEXT NOT NULL DEFAULT 'anonymous',
      unit_id      TEXT NOT NULL,
      question_id  TEXT NOT NULL,
      question     TEXT NOT NULL,
      user_answer  TEXT,
      correct_answer TEXT,
      review_count   INTEGER DEFAULT 0,
      next_review    TEXT,
      created_at     TEXT DEFAULT (datetime('now'))
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS user_profile (
      id         INTEGER PRIMARY KEY CHECK (id = 1),
      preferences TEXT DEFAULT '{}',
      created_at  TEXT DEFAULT (datetime('now'))
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS chat_history (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      role       TEXT NOT NULL,
      content    TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS learners (
      learner_id   TEXT PRIMARY KEY,
      name         TEXT NOT NULL DEFAULT '',
      created_at   TEXT DEFAULT (datetime('now')),
      last_seen_at TEXT DEFAULT (datetime('now'))
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS learner_progress (
      learner_id     TEXT NOT NULL,
      sub_id         TEXT NOT NULL,
      step           TEXT NOT NULL DEFAULT 'flashcard',
      flashcard_done INTEGER NOT NULL DEFAULT 0,
      quiz_score     REAL,
      updated_at     TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (learner_id, sub_id)
    )
  `)

  // 旧数据库迁移：补 learner_id 列；老数据归到 anonymous，不会串给新浏览器
  function ensureColumn(table, column, definition) {
    const info = db.exec(`PRAGMA table_info(${table})`)
    const columns = info[0]?.values?.map(row => row[1]) || []
    if (!columns.includes(column)) {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
      console.log(`[db] migrated ${table}.${column}`)
    }
  }
  ensureColumn('quiz_attempts', 'learner_id', "TEXT NOT NULL DEFAULT 'anonymous'")
  ensureColumn('error_book', 'learner_id', "TEXT NOT NULL DEFAULT 'anonymous'")
  ensureColumn('learners', 'streak_days', 'INTEGER DEFAULT 0')
  ensureColumn('learners', 'last_study_date', 'TEXT')
  ensureColumn('learners', 'points', 'INTEGER DEFAULT 0')
  db.run('CREATE INDEX IF NOT EXISTS idx_quiz_attempts_learner ON quiz_attempts(learner_id, unit_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_error_book_learner ON error_book(learner_id, created_at)')

  // 初始化默认进度数据
  const existing = db.exec("SELECT COUNT(*) as cnt FROM unit_progress")
  if (existing[0]?.values[0]?.[0] === 0) {
    db.run("INSERT INTO unit_progress (unit_id, phase) VALUES ('bone', 'flashcard')")
    db.run("INSERT INTO unit_progress (unit_id, phase) VALUES ('muscle', 'locked')")
    db.run("INSERT INTO user_profile (id, preferences) VALUES (1, '{}')")
  }

  // 持久化辅助
  db.save = () => {
    const data = db.export()
    const buffer = Buffer.from(data)
    fs.writeFileSync(DB_PATH, buffer)
  }

  // 初始保存
  db.save()

  return db
}
