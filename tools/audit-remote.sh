#!/bin/bash
# Full-filesystem audit: every real path, its size and file count, so the local
# copy can be checked against it directory by directory.
echo "=== TOP-LEVEL AUDIT ==="
for d in /root /opt /home /srv /tmp /etc /usr /var /package /command /run /init /bin /sbin /lib /lib64 /boot /mnt /media; do
  [ -e "$d" ] || continue
  s=$(du -sh "$d" 2>/dev/null | cut -f1)
  n=$(find "$d" -type f 2>/dev/null | wc -l)
  l=$(find "$d" -type l 2>/dev/null | wc -l)
  printf '%-14s size=%-8s files=%-7s symlinks=%s\n' "$d" "$s" "$n" "$l"
done

echo
echo "=== /usr BREAKDOWN ==="
du -sh /usr/* 2>/dev/null | sort -rh

echo
echo "=== /var BREAKDOWN ==="
du -sh /var/* 2>/dev/null | sort -rh | head -8

echo
echo "=== /package BREAKDOWN ==="
du -sh /package/* 2>/dev/null | sort -rh

echo
echo "=== /usr/local BREAKDOWN ==="
du -sh /usr/local/* 2>/dev/null | sort -rh
