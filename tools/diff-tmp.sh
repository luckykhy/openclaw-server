#!/bin/bash
# List /tmp's real files (excluding the tarballs we made) so the local copy can
# be diffed against it entry by entry.
find /tmp -type f \
  -not -name 'openclaw-full.tar.gz' -not -name 'server-root.tar.gz' \
  -not -name 'openclaw-state.tar.gz' -not -name 'openclaw-logs.tar.gz' \
  -not -name 'server-extras.tar.gz' -not -name 'server-final.tar.gz' \
  -not -name '_audit.sh' 2>/dev/null | sed 's|^/tmp/||' | sort
