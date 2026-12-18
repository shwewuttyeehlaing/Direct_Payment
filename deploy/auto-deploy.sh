#!/usr/bin/env bash
# 2026-12-18  ShweWYH
set -euo pipefail

APP=/srv/directpayment
as_apps() { runuser -u apps -- "$@"; }

exec 9>/run/directpayment-deploy.lock
flock -n 9 || exit 0

as_apps git -C "$APP" fetch -q origin main
OLD=$(as_apps git -C "$APP" rev-parse HEAD)
NEW=$(as_apps git -C "$APP" rev-parse origin/main)
[ "$OLD" = "$NEW" ] && exit 0

echo "deploy ${OLD:0:7} -> ${NEW:0:7}"
as_apps git -C "$APP" merge --ff-only -q origin/main

cd "$APP/demo"
if ! as_apps git -C "$APP" diff --quiet "$OLD" "$NEW" -- demo/package-lock.json; then
  as_apps npm ci --no-audit --no-fund
fi
as_apps npm run build

systemctl restart directpayment
echo "done: $(systemctl is-active directpayment)"
