#!/bin/bash
# Definitive parity check: server file counts per downloaded path vs local.
echo "=== SERVER (downloaded scope) ==="
printf 'openclaw pkg        : %s\n' "$(find /usr/lib/node_modules/openclaw -type f | wc -l)"
printf '/root (ex .npm)    : %s\n' "$(find /root -type f -not -path '*/.npm/*' | wc -l)"
printf '/opt               : %s\n' "$(find /opt -type f | wc -l)"
printf '/home              : %s\n' "$(find /home -type f | wc -l)"
printf '/srv               : %s\n' "$(find /srv -type f | wc -l)"
printf '/etc               : %s\n' "$(find /etc -type f | wc -l)"
printf '/tmp (ex our tgz)  : %s\n' "$(find /tmp -type f -not -name 'openclaw-full.tar.gz' -not -name 'server-root.tar.gz' -not -name 'openclaw-state.tar.gz' -not -name 'openclaw-logs.tar.gz' -not -name 'server-extras.tar.gz' -not -name 'server-final.tar.gz' | wc -l)"
printf '/usr/local/bin(real): %s\n' "$(find /usr/local/bin -maxdepth 1 -type f | wc -l)"
printf '/var/cache/assets  : %s\n' "$(find /var/cache/openclaw_assets -type f | wc -l)"
printf '/var/log(oc+bot)   : %s\n' "$(find /var/log/openclaw /var/log/botenvd -type f | wc -l)"

echo
echo "=== SERVER TOTAL (downloaded scope) ==="
find /usr/lib/node_modules/openclaw /root /opt /home /srv /etc /tmp /usr/local/bin /var/cache/openclaw_assets /var/log/openclaw /var/log/botenvd -type f \
  -not -path '*/.npm/*' \
  -not -name 'openclaw-full.tar.gz' -not -name 'server-root.tar.gz' -not -name 'openclaw-state.tar.gz' \
  -not -name 'openclaw-logs.tar.gz' -not -name 'server-extras.tar.gz' -not -name 'server-final.tar.gz' 2>/dev/null | wc -l
