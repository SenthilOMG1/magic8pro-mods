#!/system/bin/sh
# late_start service: wait for boot, then apply every enabled feature and start the watcher
MODDIR=${0%/*}
(/system/bin/sh "$MODDIR/bin/mods" boot >/dev/null 2>&1 &)
