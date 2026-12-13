# feat-game.sh - low-latency Wi-Fi for game streaming (PS Remote Play, Steam Link, Moonlight...).
#  * a helper (lib/lowlat.dex, app_process) holds a LOW_LATENCY Wi-Fi lock credited to the
#    streaming apps; Android only activates it while one of them is in front with the screen on,
#    so it costs no battery otherwise.
#  * stops Android's "look for a better network" scans while connected (each parks the radio
#    off-channel ~300 ms = a stream hitch). Roaming between mesh nodes is done by the Wi-Fi chip.
# Also: shizuku=1 starts Shizuku as root if it is installed but not running.
GAME_APPS="com.playstation.remoteplay com.valvesoftware.steamlink com.limelight com.microsoft.xcloud com.nvidia.geforcenow com.parsec.app"

game_pids() { ps -A -o PID=,ARGS= | grep "[a]pp_process /system/bin LowLat" | awk '{print $1}'; }
game_pid() { game_pids | head -1; }

game_on() {
  uids=""
  for p in $GAME_APPS; do
    u=$(pm list packages -U "$p" 2>/dev/null | sed -n "s/^package:$p uid:\([0-9]*\).*/\1/p")
    [ -n "$u" ] && uids="$uids $u"
  done
  [ -z "$uids" ] && { ok game "no streaming apps installed - nothing to do"; return; }
  old=$(game_pids); [ -n "$old" ] && kill $old
  cp "$MODDIR/lib/lowlat.dex" "$RUN/lowlat.dex"; chmod 644 "$RUN/lowlat.dex"
  # double fork: the inner sh exits at once, so the helper is re-parented to init and `mods` never waits on it
  setsid /system/bin/sh -c "cd $RUN && CLASSPATH=$RUN/lowlat.dex app_process /system/bin LowLat $uids > $RUN/lowlat.log 2>&1 < /dev/null &" </dev/null >/dev/null 2>&1
  cmd wifi set-network-selection-config enabled enabled -a 2 >/dev/null 2>&1
  cmd wifi set-ipreach-disconnect disabled >/dev/null 2>&1
  [ "$(device_config get wifi high_perf_lock_deprecated)" = false ] || device_config put wifi high_perf_lock_deprecated false
  sleep 2
  [ -n "$(game_pid)" ] && ok game "on for uids$uids" || ok game "FAILED - see $RUN/lowlat.log"
}

game_off() {
  p=$(game_pids); [ -n "$p" ] && kill $p
  cmd wifi set-network-selection-config enabled enabled -a 0 >/dev/null 2>&1
  cmd wifi set-ipreach-disconnect enabled >/dev/null 2>&1
}

game_status() { [ -n "$(game_pid)" ] && echo "helper running ($(game_pid))" || echo "helper not running"; }

shizuku_on() {
  p=$(pm path moe.shizuku.privileged.api 2>/dev/null | sed -n 's/^package://; s/base\.apk$//p' | head -1)
  [ -n "$p" ] || { ok shizuku "not installed - skipped"; return; }
  pidof shizuku_server >/dev/null && { ok shizuku "already running"; return; }
  # Shizuku's starter needs a clean environment, and it kills its own session when it is done:
  # run it in a new session (setsid) so it can never take `mods` down with it
  setsid /system/bin/sh -c "cd / && env -i PATH=/product/bin:/apex/com.android.runtime/bin:/apex/com.android.art/bin:/system_ext/bin:/system/bin:/system/xbin:/odm/bin:/vendor/bin \
     ANDROID_DATA=/data ANDROID_ROOT=/system timeout 30 ${p}lib/arm64/libshizuku.so > $RUN/shizuku.log 2>&1 < /dev/null" </dev/null >/dev/null 2>&1 &
  sleep 5
  if pidof shizuku_server >/dev/null; then ok shizuku "started"
  else ok shizuku "FAILED - this Shizuku version only stays up when started from its app (see $RUN/shizuku.log)"; fi
}
