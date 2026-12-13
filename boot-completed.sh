#!/system/bin/sh
# runs on boot_completed - also again after a soft reboot (framework restart), which kills every
# hook and the watcher; `mods boot` runs once per system_server instance, so this is idempotent
MODDIR=${0%/*}
(/system/bin/sh "$MODDIR/bin/mods" boot >/dev/null 2>&1 &)
