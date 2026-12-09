# 部署说明：GitHub → Cloudflare Pages + Node 后端

## 先看结论

前端（React + Vite）可以部署到 **Cloudflare Pages**。

后端目前是 **Express + sql.js + 本地数据库文件**，需要 Node 运行环境和可写磁盘，**不能直接跑在 Cloudflare Pages / Workers 上**。所以有两种路径：

| 方案 | 组成 | 可靠性 | 工作量 |
|---|---|---|---|
| **0. 单服务（最稳）** | 一个 Node 服务同时托管前端 `client/dist` + API | 最高：同源、无 CORS、无 Pages Function、无构建时 API 地址 | 小 |
| A. 前后端分离 | Cloudflare Pages（前端）+ Render/Railway/Fly/VPS（Node 后端） | 高，但多两个配置点（CORS / VITE_API_BASE） | 中 |
| B. 全 Cloudflare | Pages + Workers/Pages Functions + D1/R2 重写后端 | 需要重写 | 大 |

**推荐方案 0**：一个服务、一个域名，最接近传统网站，评委打开不会遇到跨域或冷启动配置问题（前提是实例常驻）。

---

## 方案 0：单服务（推荐，最省心）

`server/index.js` 已经支持同时托管 `client/dist` 和 `/api/*`。部署一个 Node 进程即可。

### 本地/服务器直接跑

```bash
npm run install:all
npm run build
npm start
# 打开 http://localhost:3001
```

### Docker / VPS（推荐）

```bash
cp server/.env.example server/.env
# 编辑 server/.env，填入 DEEPSEEK_API_KEY
docker compose up -d --build
# 打开 http://服务器IP:3001
```

- 数据库持久化在 `./data/anatomy.db`（compose 已挂载）
- `restart: unless-stopped`，服务器重启会自动拉起
- 有域名时用 Caddy/Nginx 反代到 3001；Cloudflare 只做 DNS/代理即可，不是必须

### Render / Railway 单服务

- Root Directory：**仓库根目录**（不是 `server`）
- Build Command：`npm run install:all && npm run build`
- Start Command：`npm start`
- 环境变量：`DEEPSEEK_API_KEY`、`RESET_TOKEN`、`DB_PATH`（持久磁盘路径）
- 选择**常驻实例**（Render 免费会休眠；评委会遇到冷启动）

单服务模式下**不需要** Cloudflare Pages、`VITE_API_BASE`、`CORS_ORIGIN` 或 `functions/api` 代理。

---

## 方案 A：前后端分离（Cloudflare Pages + Node 后端）

本仓库也为该方案准备了配置，并附带可选的 Pages Function 反向代理（`functions/api/[[path]].js`）。

---

## 一、推送到 GitHub

```bash
git add -A
git commit -m "release: production build"
git push origin master
```

仓库里不要提交：

- `server/.env`（密钥）
- `server/db/anatomy.db`（运行数据，已加入 .gitignore）
- `node_modules/`、`client/dist/`
- `_*_raw.txt`、`_screenshots/`、教材 PDF（已加入 .gitignore）

---

## 二、部署后端（Node）

后端目录：`server/`

在 Render / Railway / Fly.io / VPS 上：

1. Root Directory：`server`
2. Build：`npm install`
3. Start：`npm start`
4. Node：20+
5. 环境变量：
   - `DEEPSEEK_API_KEY`：DeepSeek 密钥（语音功能已删除，不再需要火山密钥）
   - `CORS_ORIGIN`：Cloudflare Pages 域名，例如 `https://anatomy-zhixue.pages.dev`
   - `RESET_TOKEN`：管理重置令牌（不设置则 `/api/reset` 禁用）
   - `DB_PATH`：可选，指向持久磁盘，例如 `/var/data/anatomy.db`
6. **持久磁盘**：把磁盘挂到数据库目录（或设置 `DB_PATH` 到挂载点）。没有持久磁盘时，实例重启会丢错题/答题记录。

启动后验证：

```bash
curl https://你的后端域名/api/health
# {"status":"ok","version":"2.0.0"}
```

---

## 三、部署前端到 Cloudflare Pages

### 1. 创建 Pages 项目
- 连接 GitHub 仓库
- Framework preset：Vite
- Build command：`npm run build`
- Build output directory：`client/dist`
- Node version：20

### 2. 选择 API 连接方式

#### 方式 A：前端直连后端（推荐，长 AI 请求更稳）

Pages 环境变量：

```text
VITE_API_BASE=https://你的后端域名/api
```

后端环境变量：

```text
CORS_ORIGIN=https://你的-pages-域名.pages.dev
```

这样浏览器直接请求后端，不经过 Pages Function，避免长请求被边缘函数超时截断。

#### 方式 B：Pages Function 代理（同源，少配 CORS）

Pages 环境变量：

```text
BACKEND_URL=https://你的后端域名
```

前端不要设置 `VITE_API_BASE`（保持 `/api` 相对路径）。

代理文件：`functions/api/[[path]].js`。
注意：DeepSeek 生成有时需要较长时间，边缘函数可能有请求时长限制；**现场演示优先用方式 A**。

### 3. SPA 路由
`client/public/_redirects` 已配置：

```text
/* /index.html 200
```

这样直接打开 `/study/...`、`/portrait`、`/errorbook` 不会 404。

### 4. 只让 API 走 Functions
`client/public/_routes.json` 已配置：

```json
{ "version": 1, "include": ["/api/*"], "exclude": [] }
```

---

## 四、数据与运营

- **没有演示数据按钮**，首次打开是全新的 0/136 状态。
- 数据库默认在 `server/db/anatomy.db`；Git 不包含该文件，后端首次启动会自动建库。
- 管理重置（需要后端 `RESET_TOKEN`）：

```bash
curl -X POST https://你的后端域名/api/reset \
  -H "x-reset-token: 你的RESET_TOKEN"
```

- **注意**：当前还没有用户隔离，所有评委共用同一份错题本/答题记录；诊断也会聚合所有人的数据。正式多人使用前建议加 `learnerId` + 数据库 `learner_id`。聊天记录、进度、计划存在各自浏览器 localStorage，不会串。

---

## 五、语音功能

已删除，包括：

- 火山 TTS / ASR 前后端代码与路由
- 浏览器录音、语音输入、自动朗读按钮
- 火山引擎环境变量
- `ws` 依赖

现在只需要 `DEEPSEEK_API_KEY`。

---

## 六、常见失败排查

### 1. `vite: not found`
已修复：根目录 `npm run build` 会检查 `client/node_modules`，缺失时自动在 `client/` 执行 `npm ci --include=dev`。

### 2. `Executing user deploy command: npx wrangler deploy` + `Missing entry-point`

说明当前项目在用 **Worker 的方式部署**，而本应用需要的是 **Pages 项目**。

- **首选**：在 Cloudflare 控制台：
  `Workers & Pages → Create → Pages → Connect to Git`，选择 `Dr.Anotomy`。
  - Build command：`npm run build`
  - Build output directory：`client/dist`
  - **不要填写 Deploy command**
- 如果确认当前已经是 **Pages 项目**，但设置了自定义 Deploy command：
  - 把 `npx wrangler deploy` 清空；或改成：
    ```bash
    npx wrangler pages deploy client/dist
    ```
- 如果项目是 Worker（地址是 `*.workers.dev`），建议新建 Pages 项目；Workers 模式不会使用 `functions/api` 和 Pages 的 `_redirects`。

### 3. 页面能打开但所有数据为空/接口报错
说明前端部署成功，但 API 后端还没配置：
- 部署 Node 后端，然后设置 `VITE_API_BASE=https://后端域名/api`（推荐），或 `BACKEND_URL=https://后端域名`（Pages Function 代理）。
- 没有后端时，内容、测验、AI 都没有数据。

## 七、上线前检查清单

- [ ] `server/.env` 没有进 Git
- [ ] `server/db/anatomy.db` 没有进 Git
- [ ] 后端持久磁盘已挂载，`/api/health` 正常
- [ ] Pages 的 `VITE_API_BASE` 或 `BACKEND_URL` 配置正确
- [ ] 后端 `CORS_ORIGIN` 包含 Pages 域名（直连方式）
- [ ] `RESET_TOKEN` 已设置
- [ ] 用手机/另一个浏览器打开 Pages 域名，完成一次闪卡 → 测验 → 错题 → AI 问答
- [ ] 确认没有 52 条测试错题（全新数据库应为 0）
