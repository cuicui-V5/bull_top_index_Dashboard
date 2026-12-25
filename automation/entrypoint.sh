#!/usr/bin/env bash
set -euo pipefail

export DISPLAY=:99
mkdir -p /data/browser-profile /data/state /tmp/ssh

# 复制只读挂载的 SSH 密钥并修正权限，避免宿主机 uid 1000 权限冲突
if [ -d /ssh_mount ]; then
  chmod 700 /tmp/ssh
  for key in id_ed25519 id_rsa id_ecdsa; do
    if [ -f "/ssh_mount/$key" ]; then
      cp "/ssh_mount/$key" "/tmp/ssh/$key"
      chmod 600 "/tmp/ssh/$key"
    fi
    if [ -f "/ssh_mount/${key}.pub" ]; then
      cp "/ssh_mount/${key}.pub" "/tmp/ssh/${key}.pub"
      chmod 644 "/tmp/ssh/${key}.pub"
    fi
  done
  if [ -f /ssh_mount/known_hosts ]; then
    cp /ssh_mount/known_hosts /tmp/ssh/known_hosts
    chmod 644 /tmp/ssh/known_hosts
  fi
  if [ -f /tmp/ssh/id_ed25519 ]; then
    export GIT_SSH_COMMAND="ssh -i /tmp/ssh/id_ed25519 -o UserKnownHostsFile=/tmp/ssh/known_hosts -o StrictHostKeyChecking=accept-new"
  elif [ -f /tmp/ssh/id_rsa ]; then
    export GIT_SSH_COMMAND="ssh -i /tmp/ssh/id_rsa -o UserKnownHostsFile=/tmp/ssh/known_hosts -o StrictHostKeyChecking=accept-new"
  fi
fi

# Git 全局配置
git config --global --add safe.directory "${REPO_DIR:-/workspace/repo}"
git config --global user.name "${GIT_AUTHOR_NAME:-cuicuiv5-ubuntu}"
git config --global user.email "${GIT_AUTHOR_EMAIL:-cjy1943222010@qq.com}"

# 清理残留的 Xvfb / Chromium 锁
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
rm -f /data/browser-profile/SingletonLock /data/browser-profile/SingletonSocket /data/browser-profile/SingletonCookie

# 启动虚拟桌面、窗口管理器、VNC 与 noVNC
Xvfb :99 -screen 0 1280x960x24 -ac >/tmp/xvfb.log 2>&1 &
for _ in $(seq 1 20); do
  if [ -S /tmp/.X11-unix/X99 ]; then
    break
  fi
  sleep 0.2
done

fluxbox >/tmp/fluxbox.log 2>&1 &
x11vnc -display :99 -forever -shared -nopw -rfbport 5900 -quiet >/tmp/x11vnc.log 2>&1 &
websockify --web=/usr/share/novnc "${NOVNC_PORT:-6080}" localhost:5900 >/tmp/novnc.log 2>&1 &

echo "[entrypoint] Xvfb/noVNC 已就绪 (DISPLAY=:99, noVNC=:${NOVNC_PORT:-6080}, Web=:${WEB_PORT:-8095})"
exec uvicorn app.main:app --host 0.0.0.0 --port "${WEB_PORT:-8095}"
