#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DATA_DIR="${HOST_DATA_DIR:-$HOME/bull-top-data}"
ENV_FILE="$SCRIPT_DIR/.env"
CONTAINER_NAME="bull-top-updater"
IMAGE_NAME="bull-top-updater:latest"

mkdir -p "$DATA_DIR/browser-profile" "$DATA_DIR/state"

if [ ! -f "$ENV_FILE" ]; then
  echo "[deploy] 未检测到 .env，从 .env.example 初始化..."
  cp "$SCRIPT_DIR/.env.example" "$ENV_FILE"
  if [ -f "$HOME/qqBot/.env" ]; then
    QQ_TOKEN="$(grep -E '^PUSH_API_TOKEN=' "$HOME/qqBot/.env" | head -n1 | cut -d'=' -f2- | tr -d '\r\"'"'" || true)"
    if [ -n "$QQ_TOKEN" ]; then
      python3 - "$ENV_FILE" "$QQ_TOKEN" <<'PY'
import sys
from pathlib import Path
env_path = Path(sys.argv[1])
token = sys.argv[2]
lines = env_path.read_text(encoding="utf-8").splitlines()
out = []
replaced = False
for line in lines:
    if line.startswith("QQ_PUSH_TOKEN="):
        out.append(f"QQ_PUSH_TOKEN={token}")
        replaced = True
    else:
        out.append(line)
if not replaced:
    out.append(f"QQ_PUSH_TOKEN={token}")
env_path.write_text("\n".join(out) + "\n", encoding="utf-8")
PY
      echo "[deploy] 已自动从 ~/qqBot/.env 读取并写入 QQ_PUSH_TOKEN（未回显）"
    fi
  fi
fi

# 安全读取端口配置
WEB_PORT="$(grep -E '^WEB_PORT=' "$ENV_FILE" | head -n1 | cut -d'=' -f2- | tr -d '\r' || true)"
NOVNC_PORT="$(grep -E '^NOVNC_PORT=' "$ENV_FILE" | head -n1 | cut -d'=' -f2- | tr -d '\r' || true)"
LAN_HOST="$(grep -E '^LAN_HOST=' "$ENV_FILE" | head -n1 | cut -d'=' -f2- | tr -d '\r' || true)"
WEB_PORT="${WEB_PORT:-8095}"
NOVNC_PORT="${NOVNC_PORT:-6080}"
LAN_HOST="${LAN_HOST:-192.168.2.250}"

if docker compose version >/dev/null 2>&1; then
  echo "[deploy] 使用 docker compose 构建并启动..."
  HOST_REPO_DIR="$REPO_DIR" HOST_DATA_DIR="$DATA_DIR" \
    docker compose -f "$SCRIPT_DIR/docker-compose.yml" up -d --build
else
  echo "[deploy] 未检测到 docker compose，使用 docker build + docker run 部署..."
  docker build -t "$IMAGE_NAME" "$SCRIPT_DIR"
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  docker run -d \
    --name "$CONTAINER_NAME" \
    --restart unless-stopped \
    --shm-size=1g \
    --add-host=host.docker.internal:host-gateway \
    -p "${WEB_PORT}:${WEB_PORT}" \
    -p "${NOVNC_PORT}:${NOVNC_PORT}" \
    --env-file "$ENV_FILE" \
    -v "$REPO_DIR:/workspace/repo" \
    -v "$DATA_DIR/browser-profile:/data/browser-profile" \
    -v "$DATA_DIR/state:/data/state" \
    -v "$HOME/.ssh:/ssh_mount:ro" \
    --health-cmd="curl -fsS http://127.0.0.1:${WEB_PORT}/health || exit 1" \
    --health-interval=30s \
    --health-timeout=5s \
    --health-retries=3 \
    --health-start-period=20s \
    "$IMAGE_NAME"
fi

echo "[deploy] 等待服务健康检查通过..."
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${WEB_PORT}/health" >/dev/null 2>&1; then
    echo "[deploy] 部署成功！"
    echo "  控制台:  http://${LAN_HOST}:${WEB_PORT}"
    echo "  noVNC:   http://${LAN_HOST}:${NOVNC_PORT}/vnc.html?autoconnect=true&resize=scale"
    exit 0
  fi
  sleep 2
done

echo "[deploy] 健康检查超时，最近容器日志如下："
docker logs --tail 50 "$CONTAINER_NAME" || true
exit 1
