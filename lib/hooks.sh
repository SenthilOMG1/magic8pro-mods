# hooks.sh - stage the Frida hook scripts and run THE watcher that (re)injects them.
# Hooks are eternalized frida-inject agents: they live inside the target process and die with it,
# so the watcher (lib/watcher.sh) re-injects into every new pid. See its header for the safety rules.
H=$MODDIR/hooks

# pid files survive reboots and pids get reused: only trust a pid whose cmdline is our watcher
watcher_pid() {
  _wp=$(cat "$RUN/watch.pid" 2>/dev/null)
  [ -n "$_wp" ] && tr '\0' ' ' < /proc/$_wp/cmdline 2>/dev/null | grep -q "$RUN/watcher.sh" && echo "$_wp"
}
watcher_running() { [ -n "$(watcher_pid)" ]; }

injecting() { ps -A -o ARGS= 2>/dev/null | grep -q "^[t]imeout [0-9]* $INJ \|^$INJ "; }

watcher_stop() {
  _wp=$(watcher_pid); [ -n "$_wp" ] && kill "$_wp" 2>/dev/null
  rm -f "$RUN/watch.pid"
  # let an injection the old watcher started finish, or the next watcher could inject a 2nd copy
  _i=0; while injecting && [ $_i -lt 70 ]; do sleep 0.5; _i=$((_i + 1)); done
  return 0
}

# merged config for the watcher; SystemUI/cameraserver hooks only on tested firmware unless allowed
stage_conf() {
  { cat "$MODDIR/conf/mods.conf"; [ -f "$CONF" ] && cat "$CONF"
    if ! tested_build && [ "${allow_untested:-0}" != 1 ]; then echo "ccblur=0"; echo "arri=0"; echo "frontcam=0"; fi
  } > "$RUN/mods.conf"
}

stage() {
  stage_conf
  cp "$MODDIR/lib/watcher.sh" "$RUN/"
  rm -f "$RUN"/*.js
  cp "$H/ccglass.js" "$H/yoyo-spoof.js" "$H/yoyo-chips.js" "$H/glog.js" "$H/hbcn.js" "$H/bprisk.js" "$RUN/"
  cp "$H/arrilut.js" "$RUN/"; glut_props   # names for arrilut.js
  for _t in m8p-painter m8p-arrics m8p-arrilut m8p-bprisk; do setprop log.tag.$_t I; done   # Honor logd hides info lines unless the tag is enabled
  sha256sum "$H/ccglass.js" | cut -c1-16 > "$RUN/ccglass.hash"
  # cameraserver gets ONE agent: frontcam (minus the stock camera app) and/or ARRI + hidden modes
  . "$RUN/mods.conf"
  { if [ "$frontcam" = 1 ]; then
      u=$(pm list packages -U com.hihonor.camera 2>/dev/null | sed -n 's/^package:com.hihonor.camera uid:\([0-9]*\).*/\1/p')
      echo "const EXCLUDE = [${u:-0}];"; cat "$H/frontcam.js"; fi
    if [ "$arri" = 1 ]; then
      echo "const GLUT_N = $(on arrilut && echo $GLUT_SLOTS || echo 0);"; cat "$H/camcaps.js" "$H/arrics.js"
      # painter: monitoring aids (camassist) and/or the Gallery LUT preview (arrilut), in its own scope
      if [ "$camassist" = 1 ] || [ "$arrilut" = 1 ]; then
        echo '(function () { try {'; cat "$H/painter.js"; echo '} catch (e) { console.log("painter load error: " + e); } })();'
      fi
    fi; } > "$RUN/cs.js"
  cmp -s "$MODDIR/bin/frida-inject" "$INJ" || cp "$MODDIR/bin/frida-inject" "$INJ"
  chmod 700 "$INJ"; chmod 644 "$RUN"/*.js
}

watcher_start() {
  [ -x "$MODDIR/bin/frida-inject" ] || { ok watcher "FAILED - bin/frida-inject missing from the module"; return 1; }
  stage
  watcher_stop
  setsid nohup /system/bin/sh "$RUN/watcher.sh" >/dev/null 2>&1 </dev/null &
  echo $! > "$RUN/watch.pid"      # the watcher rewrites it; written here too so no start is missed
  sleep 1
  watcher_running && ok watcher "on - SystemUI/cameraserver hooked within ~15 s, apps when opened" \
                  || { ok watcher "FAILED to start"; return 1; }
}

hook_state() {  # process name -> hooked / NOT hooked / not running
  p=$(pidof "$1" | awk '{print $1}')
  if [ -z "$p" ]; then echo "not running"; elif grep -q frida-agent /proc/$p/maps; then echo "hooked"; else echo "NOT hooked"; fi
}

cam_reload() {  # restart cameraserver so the watcher injects the current cs.js (or nothing)
  camera_idle || { echo "mods: a camera is in use - close it, then: mods camreload"; return 1; }
  setprop debug.frontcam.pid ""; setprop debug.arrics.pid ""
  am force-stop com.hihonor.camera
  kill "$(pidof cameraserver)" 2>/dev/null
  [ "$1" = quiet ] || echo "mods: cameraserver restarted - camera hooks reload in a few seconds"
}
