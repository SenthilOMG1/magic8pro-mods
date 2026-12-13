# customize.sh - KernelSU / Magisk installer hook (sourced by the installer; ui_print, MODPATH set)
SKIPUNZIP=0
model=$(getprop ro.product.model); build=$(getprop ro.build.version.incremental)
ui_print "- Magic 8 Pro Mods"
ui_print "  phone: $model  firmware: $build"
case "$model" in
  BKQ-*) ;;
  *) ui_print "! This module is made for the HONOR Magic 8 Pro (BKQ-*)."
     ui_print "! Mounts check their target files and skip if missing, but expect little to work." ;;
esac
[ "$model:$build" = "BKQ-N49:11.0.0.135C901E8" ] || {
  ui_print "! Untested firmware: SystemUI / camera hooks stay disabled unless you set"
  ui_print "! allow_untested=1 in /data/adb/m8p-mods/mods.conf (risk: SystemUI crash loop)."; }
[ -x "$MODPATH/bin/frida-inject" ] || [ -f "$MODPATH/bin/frida-inject" ] || ui_print "! bin/frida-inject missing: hooks will not work (use the release zip)"

D=/data/adb/m8p-mods; mkdir -p "$D"
for f in props.conf bass-extra-apps.txt bass-skip-apps.txt; do [ -f "$D/$f" ] || cp "$MODPATH/conf/$f" "$D/$f"; done
[ -f "$D/mods.conf" ] || printf '# your m8p-mods choices (1 = on, 0 = off)\n' > "$D/mods.conf"

set_perm_recursive "$MODPATH" 0 0 0755 0644
set_perm "$MODPATH/bin/mods" 0 0 0755
set_perm "$MODPATH/bin/frida-inject" 0 0 0700
for s in service.sh boot-completed.sh uninstall.sh action.sh; do set_perm "$MODPATH/$s" 0 0 0755; done
ui_print "- Everything starts OFF. Choose features on this module's page in the"
ui_print "  KernelSU manager, or from a root shell:"
ui_print "    $MODPATH/bin/mods list"
ui_print "    $MODPATH/bin/mods on ccblur bass"
