#!/usr/bin/env bash
# 阿里云轻量服务器一键部署（单服务模式）
# 用法：sudo bash scripts/deploy-aliyun.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "请用 sudo 运行：sudo bash scripts/deploy-aliyun.sh"
  exit 1
fi

REPO_DIR="${REPO_DIR:-/opt/anatomy}"
REPO_URL="${REPO_URL:-https://github.com/Yango717/Dr.Anotomy.git}"
PORT="${PORT:-3001}"
DATA_DIR="${DATA_DIR:-/opt/anatomy-data}"
DB_PATH="${DB_PATH:-$DATA_DIR/anatomy.db}"

# 更新部署时沿用已有端口，并先停掉自己的 PM2 程序，避免把它当成“端口占用”
if [ -f "$REPO_DIR/server/.env" ]; then
  EXISTING_PORT=$(grep '^PORT=' "$REPO_DIR/server/.env" | head -1 | cut -d= -f2 | tr -d '[:space:]')
  if [ -n "${EXISTING_PORT:-}" ]; then PORT="$EXISTING_PORT"; fi
fi
if command -v pm2 >/dev/null 2>&1 && pm2 describe anatomy >/dev/null 2>&1; then
  pm2 stop anatomy >/dev/null 2>&1 || true
fi

# 1G 内存自动加 2G swap，避免 npm build 被杀
MEM_MB=$(free -m | awk '/Mem:/{print $2}')
if [ "${MEM_MB:-0}" -lt 2048 ] && ! swapon --show 2>/dev/null | grep -q .; then
  echo "内存较小（${MEM_MB}MB），创建 2G swap ..."
  if ! fallocate -l 2G /swapfile 2>/dev/null; then
    dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  fi
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 端口被占用时自动顺延，避免和服务器上旧服务冲突
if command -v ss >/dev/null 2>&1; then
  while ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${PORT}$"; do
    echo "端口 ${PORT} 已被占用，改用 $((PORT + 1))"
    PORT=$((PORT + 1))
  done
fi
echo "将使用端口: $PORT"

echo "[1/7] 安装基础工具"
if command -v apt-get >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y git curl ca-certificates openssl
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y git curl ca-certificates openssl
elif command -v yum >/dev/null 2>&1; then
  yum install -y git curl ca-certificates openssl
else
  echo "无法识别包管理器，请手动安装 git/curl"
  exit 1
fi

echo "[2/7] 检查 Node.js"
NODE_OK=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
  if [ "$NODE_MAJOR" -ge 18 ]; then NODE_OK=1; fi
fi

if [ "$NODE_OK" -ne 1 ]; then
  echo "安装 Node.js 20 ..."
  if command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    dnf module install -y nodejs:20 || {
      curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
      dnf install -y nodejs
    }
  else
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    yum install -y nodejs
  fi
fi

echo "Node: $(node -v), npm: $(npm -v)"

echo "[3/7] 获取代码"
if [ -d "$REPO_DIR/.git" ]; then
  cd "$REPO_DIR"
  git pull --ff-only
else
  mkdir -p "$(dirname "$REPO_DIR")"
  git clone "$REPO_URL" "$REPO_DIR"
  cd "$REPO_DIR"
fi

echo "[4/7] 安装依赖并构建前端"
cd "$REPO_DIR/client"
npm ci --include=dev --no-audit --no-fund
cd "$REPO_DIR/server"
npm ci --no-audit --no-fund
cd "$REPO_DIR"
npm run build

echo "[5/7] 配置环境变量"
mkdir -p "$DATA_DIR"
chmod 700 "$DATA_DIR"

if [ -f "$REPO_DIR/server/.env" ]; then
  echo "已存在 server/.env，保留原配置（更新 PORT=$PORT）"
  if grep -q '^PORT=' "$REPO_DIR/server/.env"; then
    sed -i "s/^PORT=.*/PORT=$PORT/" "$REPO_DIR/server/.env"
  else
    echo "PORT=$PORT" >> "$REPO_DIR/server/.env"
  fi
else
  read -rsp "请输入 DEEPSEEK_API_KEY（输入不回显）: " DEEPSEEK_KEY
  echo
  if [ -z "${DEEPSEEK_KEY:-}" ]; then
    echo "DEEPSEEK_API_KEY 不能为空"
    exit 1
  fi
  if command -v openssl >/dev/null 2>&1; then
    RESET_TOKEN=$(openssl rand -hex 24)
  else
    RESET_TOKEN=$(date +%s%N | sha256sum | cut -c1-32)
  fi
  cat > "$REPO_DIR/server/.env" <<EOF
PORT=$PORT
DEEPSEEK_API_KEY=$DEEPSEEK_KEY
RESET_TOKEN=$RESET_TOKEN
DB_PATH=$DB_PATH
EOF
  chmod 600 "$REPO_DIR/server/.env"
  echo "已写入 server/.env"
fi

echo "[6/7] 启动/重启 PM2"
npm install -g pm2 --no-audit --no-fund
if pm2 describe anatomy >/dev/null 2>&1; then
  pm2 restart anatomy --update-env
else
  pm2 start npm --name anatomy -- start
fi
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

echo "[7/7] 配置系统防火墙"
if command -v firewall-cmd >/dev/null 2>&1; then
  firewall-cmd --permanent --add-port="${PORT}/tcp" >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
elif command -v ufw >/dev/null 2>&1; then
  ufw allow "${PORT}/tcp" >/dev/null 2>&1 || true
fi

PUBLIC_IP=$(curl -fsS --max-time 5 http://100.100.100.200/latest/meta-data/eipv4 2>/dev/null \
  || curl -fsS --max-time 5 http://100.100.100.200/latest/meta-data/public-ipv4 2>/dev/null \
  || curl -fsS --max-time 5 ifconfig.me 2>/dev/null \
  || echo "你的公网IP")

echo
echo "=========================================="
echo "部署完成"
echo "访问:      http://$PUBLIC_IP:$PORT"
echo "健康检查:  http://$PUBLIC_IP:$PORT/api/health"
echo
echo "如果打不开：阿里云控制台 → 防火墙 → 放行 TCP $PORT"
echo "查看日志: pm2 logs anatomy"
echo "重启:     pm2 restart anatomy"
echo "=========================================="
