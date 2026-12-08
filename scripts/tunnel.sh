#!/usr/bin/env bash
# 把本机 8787 暴露成 HTTPS：优先 Cloudflare 快速隧道，失败回退 Serveo
cd "$(dirname "$0")/.." || exit 1
bash scripts/start.sh

echo "opening tunnel..."
nohup cloudflared tunnel --url http://127.0.0.1:8787 --no-autoupdate > /tmp/cf.log 2>&1 &
CF_PID=$!
for i in $(seq 1 12); do
  U=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" /tmp/cf.log | head -1)
  [ -n "$U" ] && break
  sleep 1
done

if [ -n "$U" ]; then
  echo "PUBLIC_URL=$U"
else
  kill $CF_PID 2>/dev/null
  echo "cloudflare unavailable, fallback to serveo…"
  nohup ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
    -o ExitOnForwardFailure=yes -R 80:localhost:8787 serveo.net > /tmp/serveo.log 2>&1 &
  sleep 10
  U=$(grep -oE "https://[a-z0-9-]+\.serveousercontent\.com" /tmp/serveo.log | head -1)
  echo "PUBLIC_URL=$U"
  echo "(免费隧道首次访问会出现 Serveo 提示页，点 Continue to Site 即可)"
fi
