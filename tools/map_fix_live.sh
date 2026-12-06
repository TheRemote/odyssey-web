#!/bin/bash
# Live content for map fixes (docs/map-editing-rules.md), one SSH connection per step.
#
#   tools/map_fix_live.sh pull    <dir>          live content -> <dir>/sessions-content.json (+ sha)
#   tools/map_fix_live.sh install <dir> <label>  <dir>/sessions-content.json -> live, if live is
#                                                still what was pulled; backup, owner check
#   tools/map_fix_live.sh local   <dir>          the same content to the local server (8091)
#
# ODYSSEY_SSH (default: the deploy key and host used by .saves/work/deploy-public.sh).
set -euo pipefail
SSH=${ODYSSEY_SSH:-"ssh -i /home/james/Desktop/light.pem -o BatchMode=yes ubuntu@origin.jamesachambers.com"}
D=/var/lib/odysseyclassic
mode=${1:?pull|install|local}
dir=${2:?dir}
mkdir -p "$dir"
case $mode in
pull)
  timeout 120 $SSH "sudo -n cat $D/sessions-content.json" > "$dir/sessions-content.json"
  sha256sum "$dir/sessions-content.json" | cut -d' ' -f1 > "$dir/pulled.sha"
  cp "$dir/sessions-content.json" "$dir/pulled.json"
  rm -f "$dir"/sessions.json* "$dir"/sessions-world.json "$dir"/sessions-guides.json
  echo "pulled $(wc -c < "$dir/sessions-content.json") bytes, sha $(cut -c1-12 "$dir/pulled.sha")"
  ;;
install)
  label=${3:?label}
  sha=$(cat "$dir/pulled.sha")
  # Only maps may have changed.
  python3 - "$dir" <<'PY'
import json, sys
d = sys.argv[1]
a = json.load(open(d + '/pulled.json')); b = json.load(open(d + '/sessions-content.json'))
other = [k for k in set(a) | set(b) if k != 'maps' and a.get(k) != b.get(k)]
if other: sys.exit(f'refusing: more than maps changed: {other}')
print('maps changed:', sorted(i for i in b['maps'] if a['maps'].get(i) != b['maps'][i]))
PY
  script=$(cat <<EOF
set -e
sudo -n systemctl stop odysseyclassic
now=\$(sudo -n sha256sum $D/sessions-content.json | cut -d' ' -f1)
if [ "\$now" != "$sha" ]; then echo "ABORT: live content changed since the pull"; sudo -n systemctl start odysseyclassic; rm -f /tmp/$label.json; exit 3; fi
b=$D/backups/$label-\$(date -u +%Y%m%dT%H%M%SZ)
sudo -n mkdir -p \$b && sudo -n cp -a $D/sessions-content.json \$b/ && echo "backup \$b"
sudo -n install -o odyssey -g odyssey -m 600 /tmp/$label.json $D/sessions-content.json
rm -f /tmp/$label.json
sudo -n systemctl start odysseyclassic
for i in \$(seq 1 90); do c=\$(curl -s -o /dev/null -w '%{http_code}' -m 3 http://127.0.0.1:8091/api/health || true); [ "\$c" = 200 ] && break; sleep 1; done
echo "health \$c"
sudo -n ls -la $D | grep sessions | grep -v " odyssey odyssey " && echo "OWNERSHIP WRONG" || echo "ownership ok"
EOF
)
  timeout 300 $SSH "cat > /tmp/$label.json; cat > /tmp/$label.sh <<'XX'
$script
XX
bash /tmp/$label.sh; rm -f /tmp/$label.sh" < "$dir/sessions-content.json"
  ;;
local)
  cd /home/james/odyssey-web
  export PATH=/home/james/.hermes/tools/node-26.12.1-linux-x64/bin:$PATH
  p=$(ss -ltnp | grep '127.0.0.1:8091 ' | grep -o 'pid=[0-9]*' | cut -d= -f2 || true)
  b=.saves/backups/pre-restart-$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$b"; cp -a .saves/sessions*.json "$b"/
  [ -n "$p" ] && kill "$p"
  for i in $(seq 1 30); do ss -ltn | grep -q ':8091 ' || break; sleep 1; done
  cp "$dir/sessions-content.json" .saves/sessions-content.json
  setsid nohup node server.mjs >> .saves/server-8091.log 2>&1 < /dev/null & disown
  for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' -m 3 http://127.0.0.1:8091/api/health || true); [ "$c" = 200 ] && break; sleep 1; done
  echo "8091 $c"
  ;;
esac
