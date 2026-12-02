#!/bin/bash
# Search the whole filesystem for project-named files that live OUTSIDE the
# directories already pulled down locally (/root minus .npm, /opt, /home, /srv,
# /tmp minus our tarballs, /etc, /usr/lib/node_modules/openclaw).
echo "=== project-named files outside the downloaded set ==="
find /usr /var /package /command /run /init /bin /sbin /lib /lib64 /boot /mnt /media /root/.npm \
  \( -iname '*openclaw*' -o -iname '*botagent*' -o -iname '*botenv*' -o -iname '*relay*' \
     -o -iname '*stepclaw*' -o -iname '*clawhub*' -o -iname '*lark*' -o -iname '*wecom*' \
     -o -iname '*ability*' -o -iname '*internal-skill*' -o -iname '*security-guard*' \) \
  -not -path '*/node_modules/*' 2>/dev/null | head -40

echo
echo "=== count ==="
find /usr /var /package /command /run /init /bin /sbin /lib /lib64 /boot /mnt /media /root/.npm \
  \( -iname '*openclaw*' -o -iname '*botagent*' -o -iname '*botenv*' -o -iname '*relay*' \
     -o -iname '*stepclaw*' -o -iname '*clawhub*' -o -iname '*lark*' -o -iname '*wecom*' \
     -o -iname '*ability*' -o -iname '*internal-skill*' -o -iname '*security-guard*' \) \
  -not -path '*/node_modules/*' 2>/dev/null | wc -l

echo
echo "=== /usr/local/bin (toolchain shims?) ==="
ls /usr/local/bin 2>/dev/null | head -20

echo
echo "=== /var/lib top ==="
du -sh /var/lib/* 2>/dev/null | sort -rh | head -6
