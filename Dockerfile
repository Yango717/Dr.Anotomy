# 单服务镜像：Node 后端 + 前端构建产物
FROM node:20-alpine

WORKDIR /app

# 先装依赖，利用 Docker 层缓存
COPY package.json package-lock.json ./
COPY client/package.json client/package-lock.json ./client/
COPY server/package.json server/package-lock.json ./server/
RUN npm ci \
 && cd client && npm ci --include=dev \
 && cd ../server && npm ci

# 复制源码与内容（content/ 必须保留）
COPY . .

# 构建前端到 client/dist
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["node", "server/index.js"]
