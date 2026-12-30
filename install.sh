#!/usr/bin/env bash
# Installs the summary as ONE service in Ian's existing central Compose project.
# Never rewrites or relocates either existing dashboard or changes their sync jobs.
set -Eeuo pipefail
umask 077
ROOT="https://raw.githubusercontent.com/isweeners/Risk-Monitor/main"
APP="$HOME/.config/appdata/risk-monitor"
COMPOSE_DIR="$HOME/.docker/compose"
BASE="$COMPOSE_DIR/docker-compose.yml"
OVERRIDE="$COMPOSE_DIR/docker-compose.override.yml"
WAR="$HOME/.config/appdata/world-war-risk-dashboard/site"
AI="$HOME/.config/appdata/ai-bubble-risk-dashboard/site"
SERVICE=risk-monitor
die() { echo "ERROR: $*" >&2; exit 1; }
for cmd in curl python3 docker; do command -v "$cmd" >/dev/null || die "Missing prerequisite: $cmd"; done
[[ -f "$BASE" && -f "$OVERRIDE" ]] || die "Expected central compose files not found"
[[ ! -e "$APP" ]] || die "Existing app directory $APP; stopping to preserve it"
for site in "$WAR" "$AI"; do
  [[ -s "$site/index.html" && -s "$site/data/index.json" ]] || die "Existing dashboard not found: $site"
  python3 - "$site/data/index.json" <<'PYDATA'
import sys,json
d=json.load(open(sys.argv[1]))
assert d["schemaVersion"]==1 and d["observations"][0]["score"]==5 and d["observations"][-1]["date"]==d["asOf"],"Invalid source dataset"
PYDATA
done
cd "$COMPOSE_DIR"
docker compose config --quiet
services=$(docker compose config --services)
grep -Fxq 'world-war-risk-dashboard' <<<"$services" || die "World War service not present in central Compose project"
grep -Fxq 'ai-bubble-risk-dashboard' <<<"$services" || die "AI Bubble service not present in central Compose project"
if grep -Fxq "$SERVICE" <<<"$services"; then die "risk-monitor already configured"; fi
python3 - <<'PYPORT'
import socket
s=socket.socket()
try: s.bind(("0.0.0.0",8082))
except OSError as e: raise SystemExit("Port 8082 unavailable: "+str(e))
finally: s.close()
PYPORT
stage=$(mktemp -d)
candidate=$(mktemp "$COMPOSE_DIR/.risk-monitor-override.XXXXXXXX")
trap 'rm -rf -- "$stage"; rm -f -- "$candidate"' EXIT
mkdir -p "$stage/site/impeachment"
fetch() {
  curl -fsS --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 45 --retry 2 --max-filesize 5000000 "$ROOT/$1" -o "$stage/$1"
}
fetch site/index.html
fetch site/impeachment/index.html
fetch site/monitor.css
fetch site/monitor.js
fetch site/impeachment.json
fetch site/signals.css
fetch site/signals.js
fetch nginx.conf
fetch compose-entry.yml
for f in site/impeachment/index.html site/index.html site/monitor.css site/monitor.js site/impeachment.json site/signals.css site/signals.js nginx.conf compose-entry.yml; do [[ -s "$stage/$f" ]] || die "Empty downloaded file: $f"; done
backup=$(mktemp "$OVERRIDE.backup.XXXXXXXX")
cp -p -- "$OVERRIDE" "$backup"
# The observed central file has a conventional block-form services mapping.
# Insert the new service before the next root-level mapping key if present.
# Preserve every existing byte and only add the downloaded service entry.
python3 - "$backup" "$stage/compose-entry.yml" "$candidate" <<'PYMERGE'
import pathlib,sys,re
original=pathlib.Path(sys.argv[1]).read_bytes().decode("utf-8")
snippet=pathlib.Path(sys.argv[2]).read_bytes().decode("utf-8")
assert re.match(r"^  risk-monitor:\n",snippet),"Unexpected service snippet"
matches=list(re.finditer(r"^services:[ \t]*(?:#[^\n]*)?\n",original,re.M))
assert len(matches)==1,"Expected one block-form top-level services mapping"
start=matches[0].end()
assert not re.search(r"^  risk-monitor:",original,re.M),"Service already present"
after=re.search(r"^(?:[A-Za-z0-9_.-]+:|---\s*$|\.\.\.\s*$)",original[start:],re.M)
end=start+after.start() if after else len(original)
prefix=original[:end]
result=prefix+("" if prefix.endswith("\n") else "\n")+"\n"+snippet.rstrip("\n")+"\n"+original[end:]
pathlib.Path(sys.argv[3]).write_bytes(result.encode("utf-8"))
PYMERGE
chmod --reference="$OVERRIDE" "$candidate"
docker compose -f "$BASE" -f "$candidate" config --quiet
docker compose -f "$BASE" -f "$candidate" config --services | grep -Fxq "$SERVICE" || die "New service missing from candidate"
cmp -s "$OVERRIDE" "$backup" || die "Override changed during preparation; stopping"
# Create only new appdata; both existing dashboards remain read-only bind mounts.
mkdir -p "$(dirname "$APP")"
mkdir -m 755 "$APP" "$APP/site" "$APP/site/worldwar" "$APP/site/ai" "$APP/site/impeachment"
install -m 644 "$stage/site/impeachment/index.html" "$APP/site/impeachment/"
install -m 644 "$stage/site/index.html" "$stage/site/monitor.css" "$stage/site/monitor.js" "$stage/site/impeachment.json" "$stage/site/signals.css" "$stage/site/signals.js" "$APP/site/"
install -m 644 "$stage/nginx.conf" "$APP/nginx.conf"
mv -f -- "$candidate" "$OVERRIDE"
echo "Compose override backup: $backup"
docker compose config --quiet
docker compose up -d --no-deps "$SERVICE"
for i in {1..20}; do
  if curl -fsS --max-time 3 http://127.0.0.1:8082/ -o "$stage/root.html"; then break; fi
  sleep 1
done
cmp -s "$stage/root.html" "$APP/site/index.html" || die "Summary HTTP check failed; inspect docker compose logs risk-monitor"
curl -fsS --max-time 5 http://127.0.0.1:8082/worldwar/ -o "$stage/war.html"
curl -fsS --max-time 5 http://127.0.0.1:8082/ai/ -o "$stage/ai.html"
cmp -s "$stage/war.html" "$WAR/index.html" || die "World War subpage verification failed"
cmp -s "$stage/ai.html" "$AI/index.html" || die "AI Bubble subpage verification failed"
curl -fsS --max-time 5 http://127.0.0.1:8082/impeachment/ -o "$stage/imp.html"
cmp -s "$stage/imp.html" "$APP/site/impeachment/index.html" || die "Impeachment verification failed"
for path in worldwar ai; do
  curl -fsS --max-time 5 "http://127.0.0.1:8082/$path/data/index.json" -o "$stage/$path.json"
  python3 - "$stage/$path.json" <<'PYCHECK'
import json,sys
d=json.load(open(sys.argv[1]));assert d["schemaVersion"]==1 and d["observations"][-1]["date"]==d["asOf"]
print("Validated:",d["asOf"],"displayed risk",round(10-d["observations"][-1]["score"],2))
PYCHECK
done
echo "Risk Monitor installed in central Compose. Summary and all three subpages verified on port 8082."
echo "Existing dashboards, their data, and sync schedules were left unchanged."

echo "For optional live prediction-market data, run the documented update-signals.sh upgrade."
