#!/usr/bin/env bash
# In-place signals feature upgrade; no container restart or Compose/proxy edits.
set -Eeuo pipefail
umask 077
APP="$HOME/.config/appdata/risk-monitor"
SITE="$APP/site"
ROOT="https://raw.githubusercontent.com/isweeners/Risk-Monitor/main"
die(){ echo "ERROR: $*" >&2; exit 1; }
for cmd in curl python3 crontab cmp; do command -v "$cmd" >/dev/null || die "Missing prerequisite: $cmd"; done
[[ -s "$SITE/index.html" && -s "$SITE/monitor.js" && -s "$SITE/monitor.css" ]] || die "Install Risk Monitor first"
curl -fsS --max-time 5 http://127.0.0.1:8082/ >/dev/null || die "Risk Monitor is not responding on port 8082"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/site"
fetch(){ curl -fsS --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 45 --retry 2 --max-filesize 5000000 "$ROOT/$1" -o "$stage/$1"; }
for f in site/index.html site/signals.css site/signals.js sync-polymarket.py; do fetch "$f"; [[ -s "$stage/$f" ]] || die "Empty download: $f"; done
grep -Fq 'Prediction Market Signals' "$stage/site/index.html" || die "Unexpected summary HTML"
grep -Fq 'signals.js' "$stage/site/index.html" || die "Missing signals client"
python3 -m py_compile "$stage/sync-polymarket.py"
# Read and preserve unrelated user cron entries byte-for-byte.
read_cron(){
  if ! crontab -l >"$1" 2>"$stage/cron.err"; then
    grep -qi 'no crontab' "$stage/cron.err" || die "Cannot read crontab: $(cat "$stage/cron.err")"
    : >"$1"
  fi
}
read_cron "$stage/old.cron"
python3 - "$stage/old.cron" "$stage/new.cron" "$APP" "$(command -v python3)" <<'PY'
import pathlib,re,shlex,sys
old,new,app,python=sys.argv[1:]
s=pathlib.Path(old).read_text()
marker="# risk-monitor-polymarket"
# One managed job, no change to existing dashboard sync/review schedules.
s="".join(line for line in s.splitlines(keepends=True) if not line.rstrip().endswith(marker))
if s and not s.endswith("\n"): s+="\n"
args=[python,app+"/sync-polymarket.py","--output",app+"/site/data/polymarket.json"]
log=shlex.quote(app+"/polymarket-sync.log")
cmd=" ".join(shlex.quote(a) for a in args)+" >> "+log+" 2>&1"
if "%" in cmd or "\n" in cmd: raise SystemExit("Unsupported cron path")
pathlib.Path(new).write_text(s+"*/30 * * * * "+cmd+" "+marker+"\n")
PY
mkdir -p -m 700 "$APP/.signal-backups"
backup=$(mktemp -d "$APP/.signal-backups/signals-XXXXXXXX")
for f in site/index.html site/signals.css site/signals.js sync-polymarket.py; do
  mkdir -p "$backup/$(dirname "$f")"
  if [[ -f "$APP/$f" ]]; then cp -p -- "$APP/$f" "$backup/$f"; fi
done
cp "$stage/old.cron" "$backup/crontab.txt"
echo "Backup: $backup"
# Publish new static assets first, HTML last; the old page can keep loading.
mkdir -p -m 755 "$SITE/data"
for f in site/signals.css site/signals.js sync-polymarket.py site/index.html; do
  tmp=$(mktemp "$(dirname "$APP/$f")/.signals-XXXXXXXX")
  install -m 644 "$stage/$f" "$tmp"
  mv -f -- "$tmp" "$APP/$f"
done
# Verify content actually served through existing read-only bind mount.
for f in index.html signals.css signals.js; do
  curl -fsS --max-time 8 "http://127.0.0.1:8082/$f" -o "$stage/served"
  cmp -s "$stage/served" "$SITE/$f" || die "Served file mismatch: $f; backup is $backup"
done
read_cron "$stage/check.cron"
cmp -s "$stage/old.cron" "$stage/check.cron" || die "Crontab changed during upgrade; existing cron left unchanged. Run this script again."
if ! cmp -s "$stage/old.cron" "$stage/new.cron"; then crontab "$stage/new.cron"; fi
read_cron "$stage/check.cron"
cmp -s "$stage/new.cron" "$stage/check.cron" || die "Crontab readback mismatch"
echo "Prediction Market Signals installed; 30-minute read-only collector scheduled."
echo "Fetching first public snapshot (this may take a minute)…"
if python3 "$APP/sync-polymarket.py" --output "$SITE/data/polymarket.json"; then
  curl -fsS --max-time 8 http://127.0.0.1:8082/data/polymarket.json -o "$stage/live.json"
  python3 - "$stage/live.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); assert d["schemaVersion"]==1 and d["source"]=="Polymarket"
print("Verified HTTP snapshot:",d["checkedAt"])
PY
else
  echo "Initial Polymarket fetch unavailable; collector will retry on schedule. No estimates were fabricated."
fi
echo "Existing Compose, ports, proxy, risk scores and other cron entries unchanged."
