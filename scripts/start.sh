#!/usr/bin/env bash
# 启动本地服务（若已在跑则跳过）
cd "$(dirname "$0")/.." || exit 1
if lsof -ti :8787 >/dev/null 2>&1; then
  echo "server already on :8787"
else
  nohup node -e "require('./server/index.js')" > /tmp/sat-srv.log 2>&1 &
  sleep 2
  echo "server started on http://127.0.0.1:8787"
fi
