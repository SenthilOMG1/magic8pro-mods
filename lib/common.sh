# common.sh - paths and helpers shared by every m8p-mods script. Sourced, never run.
# Everything here runs as root under /system/bin/sh (mksh) or KernelSU's busybox ash: POSIX only.

MODDIR=${MODDIR:-/data/adb/modules/m8p-mods}
DATA=/data/adb/m8p-mods            # user config + saved state (survives module updates)
RUN=/data/local/tmp/mods           # staged hook scripts, watcher pid/log (frida-inject reads from here)
CONF=$DATA/mods.conf
INJ=$RUN/fi                        # frida-inject, copied from $MODDIR/bin/frida-inject
TOOL=$MODDIR/lib/m8ptool.dex
NS="nsenter -t 1 -m --"            # act in init's mount namespace so every app sees our mounts

mkdir -p "$DATA" "$RUN"
chown 0:0 "$RUN"; chmod 711 "$RUN"   # root runs/sources what is in here: keep shell-uid writers out

# config: defaults from the module, then the user's copy on top
load_conf() {
  . "$MODDIR/conf/mods.conf"
  [ -f "$CONF" ] && . "$CONF"
  return 0
}
on() { eval "[ \"\${$1:-0}\" = 1 ]"; }

ok() { printf '  %-9s %s\n' "$1" "$2"; }
log() { echo "$(date '+%F %T') $*" >> "$RUN/watch.log"; }

# is $1 a mount point in init's namespace
mnt() { grep -q " $1 " /proc/1/mountinfo; }
umount_all() { while mnt "$1"; do $NS umount "$1" || break; done; }

# bind-mount file/dir $1 over $2 (replacing an older mount of ours), SELinux label $3
bind() {
  chcon -R "$3" "$1" 2>/dev/null
  mnt "$2" && $NS umount "$2"
  $NS mount --bind "$1" "$2"
}

# run the Java helper (beauty, gallery patch, bass list, LUT conversion)
tool() { (cd / && CLASSPATH=$TOOL app_process / M8pTool "$@"); }

# the camera provider used ~no CPU for 1.5 s = nothing is streaming
camera_idle() {
  pp=$(pidof vendor.qti.camera.provider-service_64); [ -z "$pp" ] && return 0
  a=$(awk '{print $14+$15}' /proc/$pp/stat); sleep 1.5; b=$(awk '{print $14+$15}' /proc/$pp/stat)
  [ $((b - a)) -lt 3 ]
}

# true on the build every hook was tested on; other builds need allow_untested=1 in mods.conf
TESTED_BUILDS="BKQ-N49:11.0.0.135C901E8"
tested_build() {
  case " $TESTED_BUILDS " in *" $(getprop ro.product.model):$(getprop ro.build.version.incremental) "*) return 0 ;; esac
  return 1
}
