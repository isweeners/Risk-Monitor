#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
echo "Installing weekly trend labels"
app="$HOME/.config/appdata/risk-monitor"
site="$app/site"
[[ -s "$site/index.html" && -s "$site/signals.js" ]] || { echo "Install Risk Monitor and signals first" >&2; exit 1; }
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
backup=$(mktemp -d "$app/backup-impeachment.XXXXXXXX")
echo "Backup $backup"
mkdir -p "$stage/impeachment" "$backup/impeachment"
files=(monitor.js impeachment/index.html index.html)
for f in "${files[@]}"; do
  echo "Downloading $f"
  curl -fsSL --proto '=https' --retry 2 --max-time 45 "https://raw.githubusercontent.com/isweeners/Risk-Monitor/726498f05f9d09c12f27cbb0a0d933813404fc94/site/$f" -o "$stage/$f"
  test -s "$stage/$f"
  if [[ -f "$site/$f" ]]; then cp -p "$site/$f" "$backup/"; fi
done
grep -q 'href="/impeachment/"' "$stage/index.html"
grep -q 'data-page="imp"' "$stage/impeachment/index.html"
grep -q 'officialScore' "$stage/monitor.js"
grep -q 'Since last week' "$stage/monitor.js"
grep -q 'monitor.js?v=weekly1' "$stage/impeachment/index.html"
grep -q 'monitor.js?v=weekly1' "$stage/index.html"
rollback(){
  trap - ERR
  echo "Verification failed. Restoring $backup" >&2
  for f in "${files[@]}"; do
    if [[ -f "$backup/$f" ]]; then cp -p "$backup/$f" "$site/$f"; else rm -f "$site/$f"; fi
  done
  exit 1
}
mkdir -p -m 755 "$site/impeachment"
trap rollback ERR
for f in "${files[@]}"; do
  tmp=$(mktemp "$site/.upgrade.XXXXXXXX")
  install -m 644 "$stage/$f" "$tmp"
  mv -f "$tmp" "$site/$f"
done
for f in "${files[@]}"; do
  curl -fsS --max-time 8 "http://127.0.0.1:8082/$f" -o "$stage/served"
  cmp "$stage/$f" "$stage/served"
done
curl -fsS --max-time 8 http://127.0.0.1:8082/impeachment/ -o "$stage/served"
cmp "$stage/impeachment/index.html" "$stage/served"
trap - ERR
echo "Weekly trend labels verified on port 8082"
