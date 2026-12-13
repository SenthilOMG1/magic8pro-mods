#!/system/bin/sh
# KernelSU / Magisk run this when the module is removed - usually EARLY in the next boot, before
# the framework is up. Then nothing of ours is mounted or hooked anyway: just stop the watcher and
# delete our files. Only on a fully booted system is everything undone live first (`mods alloff`).
MODDIR=${0%/*}
if [ "$(getprop sys.boot_completed)" = 1 ]; then
  timeout 120 /system/bin/sh "$MODDIR/bin/mods" alloff >/dev/null 2>&1
else
  p=$(cat /data/local/tmp/mods/watch.pid 2>/dev/null)
  [ -n "$p" ] && tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null | grep -q watcher.sh && kill "$p"
fi
rm -rf /data/adb/m8p-mods /data/local/tmp/mods
