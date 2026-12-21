# watcher.sh - THE one root watcher for every m8p-mods Frida hook. Started by `mods start`
# (at boot, after a soft reboot, and whenever a feature is switched on or off).
# Runs detached as root under /system/bin/sh. Everything it needs is staged in $D by `mods`.
#
#   SystemUI      <- ccglass.js            (ccblur)    ⎫ eternalized frida-inject (-e): the hook
#   cameraserver  <- cs.js (frontcam+arri) (frontcam)  ⎬ lives inside the process and dies with it,
#   YOYO          <- yoyo-spoof + chips    (yoyo)      ⎪ so this loop re-injects into every new pid.
#   videoeditor   <- glog.js               (glog)      ⎪
#   camera app    <- arrilut.js            (arrilut)   ⎪ Gallery LUT names in the ARRI looks list
#   Honor Health  <- bprisk.js             (bprisk)    ⎭ Blood pressure risk card in any country
#   HiBoard       <- hbcn.js               (hiboard)   one-shot field write (no -e, nothing stays
#                    injected): lets a Chinese Honor ID past global HiBoard's RU/KZ/BY/TR account list.
#
# Safety rules (learned the hard way, see notes/):
#  * never inject into a pid that already maps frida-agent (two copies of the same hooks recurse
#    and crash the process).
#  * apps are only injected when focused and not cgroup-frozen (frozen = frida-inject times out).
#  * SystemUI: wait 15 s after it starts; if it restarts within 5 min of our hook, assume the
#    hook crashed it and stop hooking SystemUI until the next `mods apply` (5 fast SystemUI
#    crashes = rescue-party reboot = temporary root gone).
#  * cameraserver: only injected while no camera is streaming; 2 restarts within 60 s of our hook
#    trips it off the same way. Camera app (arrilut): the same 2-strikes-in-60-s rule.
#  * Honor Health (bprisk): only once the process is 12 s old. Injected during its startup burst,
#    ART's GC suspend-all deadlocked with the new agent -> input ANR ~5 s later (12-21, twice).
#    Same 2-strikes-in-60-s trip on top.
D=/data/local/tmp/mods; INJ=$D/fi; LOG=$D/watch.log
. $D/mods.conf          # merged config staged by `mods` (module defaults + user choices)
echo $$ > $D/watch.pid
echo -1000 > /proc/$$/oom_score_adj 2>/dev/null   # never a low-memory-killer victim
log() { echo "$(date '+%F %T') $*" >> $LOG; }
log "watcher $$ started (ccblur=$ccblur arri=$arri frontcam=$frontcam yoyo=$yoyo glog=$glog bprisk=$bprisk hiboard=$hiboard camassist=$camassist arrilut=$arrilut)"

now() { read u _ < /proc/uptime; echo ${u%.*}; }
hooked() { grep -q frida-agent /proc/$1/maps 2>/dev/null; }
focused() {  # Honor puts the focused app in cpuset top-app or vip; cgroup v2 freezer must be off
  grep -qE 'cpuset:/(top-app|vip)$' /proc/$1/cgroup 2>/dev/null || return 1
  cg=$(sed -n 's/^0:://p' /proc/$1/cgroup 2>/dev/null)
  grep -q 'frozen 0' /sys/fs/cgroup$cg/cgroup.events 2>/dev/null
}
inject() {  # pid script...  -> 0 if the agent is mapped afterwards
  p=$1; shift
  for s in "$@"; do
    out=$(timeout 30 $INJ -p $p -s $D/$s -e </dev/null 2>&1 | grep -v SELinux | head -2)
    hooked $p || { log "  $s -> $p FAILED ${out:+($out)}"; return 1; }
  done
}
camera_idle() {  # camera provider used ~no CPU for 1.5 s = nothing streaming
  pp=$(pidof vendor.qti.camera.provider-service_64); [ -z "$pp" ] && return 0
  a=$(awk '{print $14+$15}' /proc/$pp/stat); sleep 1.5; b=$(awk '{print $14+$15}' /proc/$pp/stat)
  [ $((b-a)) -lt 3 ]
}

cc_seen=""; cc_at=0; cc_ready=0; cc_trip=0
cs_seen=""; cs_at=0; cs_ready=0; cs_trip=0; cs_strikes=0; cs_next=0
yv_seen=""; yv_try=0
ve_seen=""; ve_try=0
hh_seen=""; hh_try=0; hh_ready=0; hh_at=0; hh_strikes=0; hh_trip=0
ca_seen=""; ca_try=0; ca_at=0; ca_strikes=0; ca_trip=0
hb_seen=""; hb_try=0; hb_ready=0; hb_pend=0
gl_at=0; gl_last=""; GLDIR=/data/media/0/Android/data/com.hihonor.aimage.agent/files/materials/ai_lut_matchs
[ "$arri" = 1 -o "$frontcam" = 1 ] && camhook=1 || camhook=0
ss_seen=""   # system_server pid: when it changes it was a soft reboot, not a crash of our hooks
# trips and the last SystemUI hook survive watcher restarts (`mods on|off` restarts the watcher);
# only `mods apply` / `mods on ccblur|arri|frontcam` clear the trip files
BID=$(cat /proc/sys/kernel/random/boot_id)
[ "$(cat $D/cc.trip 2>/dev/null)" = "$BID" ] && { cc_trip=1; log "SystemUI auto-hook stays OFF (tripped earlier this boot)"; }
[ "$(cat $D/cs.trip 2>/dev/null)" = "$BID" ] && { cs_trip=1; log "cameraserver auto-hook stays OFF (tripped earlier this boot)"; }
[ "$(cat $D/ca.trip 2>/dev/null)" = "$BID" ] && { ca_trip=1; log "camera app (arrilut) auto-hook stays OFF (tripped earlier this boot)"; }
[ "$(cat $D/hh.trip 2>/dev/null)" = "$BID" ] && { hh_trip=1; log "Honor Health (bprisk) auto-hook stays OFF (tripped earlier this boot)"; }
if read -r cb cp ct < $D/cc.at 2>/dev/null && [ "$cb" = "$BID" ]; then cc_seen=$cp; cc_at=$ct; cc_ready=0; fi

while :; do
  t=$(now)
  set -- $(ps -A -o PID=,NAME= | awk '$2=="com.android.systemui"{s=$1} $2=="cameraserver"{c=$1}
      $2=="com.hihonor.magicvoice"{y=$1} $2=="com.hihonor.videoeditor"{v=$1} $2=="com.hihonor.hiboard"{h=$1}
      $2=="com.hihonor.camera"{k=$1} $2=="com.hihonor.health"{m=$1}
      END{print (s?s:"-"),(c?c:"-"),(y?y:"-"),(v?v:"-"),(h?h:"-"),(k?k:"-"),(m?m:"-")}')
  sui=$1; cs=$2; yv=$3; ve=$4; hb=$5; ca=$6; hh=$7
  ss=$(pidof system_server)
  if [ -n "$ss_seen" ] && [ "$ss" != "$ss_seen" ]; then
    log "soft reboot (system_server $ss_seen -> $ss): restarts not counted as hook crashes"
    cc_at=0; cc_seen=""; cs_at=0; cs_seen=""; cs_strikes=0
  fi
  ss_seen=$ss

  # --- SystemUI: control-centre glass ---
  if [ "$ccblur" = 1 ] && [ $cc_trip = 0 ] && [ "$sui" != - ]; then
    if [ "$sui" != "$cc_seen" ]; then
      if [ -n "$cc_seen" ] && [ $cc_at -gt 0 ] && [ $((t - cc_at)) -lt 300 ]; then
        cc_trip=1; echo "$BID" > $D/cc.trip; log "SystemUI restarted $((t - cc_at)) s after the ccblur hook -> SystemUI auto-hook OFF until 'mods apply'"
      fi
      cc_seen=$sui; cc_ready=$((t + 15)); cc_at=0
    fi
    if [ $cc_trip = 0 ] && [ $cc_at = 0 ] && [ $t -ge $cc_ready ]; then
      if hooked $sui || [ "$(getprop debug.ccglass.pid)" = "$sui" ]; then cc_at=1   # already has it (ccblur apply)
      else
        # bump the generation BEFORE injecting: the copy reads it at load and goes passive for
        # good if the prop changes afterwards (that bug left the glass dead after every auto-hook)
        setprop debug.ccglass.gen $(( $(getprop debug.ccglass.gen | tr -cd 0-9 | sed 's/^$/0/') + 1 ))
        setprop debug.ccglass.state on
        if inject $sui ccglass.js; then
          cc_at=$t; echo "$BID $sui $t" > $D/cc.at
          setprop debug.ccglass.pid $sui; setprop debug.ccglass.hash $(cat $D/ccglass.hash)
          log "SystemUI $sui hooked (ccblur)"
        else cc_trip=1; echo "$BID" > $D/cc.trip; log "SystemUI inject failed -> SystemUI auto-hook OFF"; fi
      fi
    fi
  fi

  # --- cameraserver: frontcam + ARRI in one agent ---
  if [ $camhook = 1 ] && [ $cs_trip = 0 ] && [ "$cs" != - ]; then
    if [ "$cs" != "$cs_seen" ]; then
      if [ -n "$cs_seen" ] && [ $cs_at -gt 1 ] && [ $((t - cs_at)) -lt 60 ]; then
        cs_strikes=$((cs_strikes + 1)); log "cameraserver restarted $((t - cs_at)) s after hook (strike $cs_strikes)"
        [ $cs_strikes -ge 2 ] && { cs_trip=1; echo "$BID" > $D/cs.trip; log "cameraserver auto-hook OFF until 'mods apply'"; }
      fi
      cs_seen=$cs; cs_ready=$((t + 3)); cs_at=0
    fi
    if [ $cs_trip = 0 ] && [ $cs_at = 0 ] && [ $t -ge $cs_ready ] && [ $t -ge $cs_next ]; then
      if hooked $cs; then cs_at=1
      elif camera_idle; then
        if inject $cs cs.js; then
          cs_at=$(now)
          [ "$frontcam" = 1 ] && setprop debug.frontcam.pid $cs
          if [ "$arri" = 1 ]; then
            setprop debug.arrics.pid $cs
            # a camera app sitting in the background cached the old characteristics
            dumpsys activity activities 2>/dev/null | grep -m1 topResumedActivity | grep -q com.hihonor.camera || am force-stop com.hihonor.camera
          fi
          log "cameraserver $cs hooked (frontcam=$frontcam arri=$arri)"
        else cs_next=$((t + 20)); fi
      else cs_next=$((t + 5)); fi   # a camera is streaming: try again later
    fi
  fi

  # --- YOYO AI Photo Agent: 600 Pro tools ---
  if [ "$yoyo" = 1 ] && [ "$yv" != - ]; then
    [ "$yv" != "$yv_seen" ] && { yv_seen=$yv; yv_try=3; }
    if [ $yv_try -gt 0 ] && focused $yv; then
      if hooked $yv; then yv_try=0
      else
        yv_try=$((yv_try - 1)); sleep 0.8
        if inject $yv yoyo-spoof.js yoyo-chips.js; then
          yv_try=0; setprop debug.yoyospoof.pid $yv
          # re-open the Photo Agent screen so its tool chips are re-read through the hook
          dumpsys activity activities 2>/dev/null | grep -m1 topResumedActivity | grep -q RetouchActivity &&
            am start --activity-clear-task -n com.hihonor.magicvoice/.retouch.RetouchActivity >/dev/null 2>&1
          log "YOYO $yv hooked"
        fi
      fi
    fi
  fi

  # --- Gallery video editor: 60fps LOG editing ---
  if [ "$glog" = 1 ] && [ "$ve" != - ]; then
    [ "$ve" != "$ve_seen" ] && { ve_seen=$ve; ve_try=3; }
    if [ $ve_try -gt 0 ] && focused $ve; then
      if hooked $ve; then ve_try=0
      else
        ve_try=$((ve_try - 1)); sleep 0.5
        inject $ve glog.js && { ve_try=0; log "video editor $ve hooked"; }
      fi
    fi
  fi

  # --- Honor Health: Blood pressure risk card (main process only; :communication keeps the watch) ---
  if [ "$bprisk" = 1 ] && [ $hh_trip = 0 ] && [ "$hh" != - ]; then
    if [ "$hh" != "$hh_seen" ]; then
      if [ $hh_at -gt 0 ] && [ $((t - hh_at)) -lt 60 ]; then   # the hooked Health died soon after
        hh_strikes=$((hh_strikes + 1)); log "Honor Health restarted $((t - hh_at)) s after bprisk (strike $hh_strikes)"
        [ $hh_strikes -ge 2 ] && { hh_trip=1; echo "$BID" > $D/hh.trip; log "Honor Health auto-hook OFF until 'mods apply'"; }
      fi
      hh_seen=$hh; hh_try=3; hh_at=0; hh_ready=$((t + 12))   # /proc starttime is unreliable here: count from first sight
    fi
    if [ $hh_trip = 0 ] && [ $hh_try -gt 0 ] && [ $t -ge $hh_ready ] && focused $hh; then
      if hooked $hh; then hh_try=0
      else
        hh_try=$((hh_try - 1)); hh_at=$t   # set first: an ANR right after injecting counts too
        inject $hh bprisk.js && { hh_try=0; log "Honor Health $hh hooked (bprisk)"; }
      fi
    fi
  fi

  # --- stock camera app: Gallery LUT names in the ARRI looks list ---
  if [ "$arrilut" = 1 ] && [ $ca_trip = 0 ] && [ "$ca" != - ]; then
    if [ "$ca" != "$ca_seen" ]; then
      if [ $ca_at -gt 0 ] && [ $((t - ca_at)) -lt 60 ]; then   # the hooked camera died soon after
        ca_strikes=$((ca_strikes + 1)); log "camera app restarted $((t - ca_at)) s after arrilut (strike $ca_strikes)"
        [ $ca_strikes -ge 2 ] && { ca_trip=1; echo "$BID" > $D/ca.trip; log "camera app auto-hook OFF until 'mods apply'"; }
      fi
      ca_seen=$ca; ca_try=3; ca_at=0
    fi
    if [ $ca_trip = 0 ] && [ $ca_try -gt 0 ] && focused $ca; then
      if hooked $ca; then ca_try=0
      else
        ca_try=$((ca_try - 1)); ca_at=$t   # set first: a crash DURING injection counts too
        inject $ca arrilut.js && { ca_try=0; log "camera app $ca hooked (arrilut)"; }
      fi
    fi
  fi

  # --- HiBoard (home left screen): accept a Chinese Honor ID ---
  # runs frida-inject in the background (no -e: it stays attached until its timeout, then unloads);
  # success = the script's "HBCN done pid <pid>" line in HiBoard's cache log.
  if [ "$hiboard" = 1 ] && [ "$hb" != - ]; then
    [ "$hb" != "$hb_seen" ] && { hb_seen=$hb; hb_try=3; hb_pend=0; hb_ready=$((t + 3)); }   # 3 s: let onCreate set its list
    if { [ $hb_try -gt 0 ] || [ $hb_pend = 1 ]; } && [ $t -ge $hb_ready ]; then
      if grep -q "HBCN done pid $hb " /data/data/com.hihonor.hiboard/cache/hblog.txt 2>/dev/null; then
        hb_try=0; hb_pend=0; log "HiBoard $hb: CN Honor ID allowed"
      elif [ $hb_pend = 1 ]; then   # last attempt finished without the marker
        hb_pend=0; [ $hb_try = 0 ] && log "HiBoard $hb: allow-CN FAILED"
      else
        cg=$(sed -n 's/^0:://p' /proc/$hb/cgroup 2>/dev/null)
        if grep -q 'frozen 0' /sys/fs/cgroup$cg/cgroup.events 2>/dev/null; then
          hb_try=$((hb_try - 1)); hb_pend=1; hb_ready=$((t + 9))
          ( timeout 8 $INJ -p $hb -s $D/hbcn.js </dev/null >/dev/null 2>&1 & )
        else hb_ready=$((t + 2)); fi
      fi
    fi
  fi

  # --- Gallery LUT import: re-read the LUTs once the image agent's DB has settled ---
  if [ "$arrilut" = 1 ] && [ $((t - gl_at)) -ge 3 ]; then
    gl_at=$t
    st=$(ls -R $GLDIR 2>/dev/null | cksum | cut -d' ' -f1)   # same stamp as glut_db_stamp
    if [ -n "$st" ] && [ "$st" != "$(cat /data/adb/m8p-mods/glut.stamp 2>/dev/null)" ]; then
      if [ "$st" = "$gl_last" ]; then   # unchanged for 3 s: the import is done
        log "Gallery LUTs changed - refreshing"
        /data/adb/modules/m8p-mods/bin/mods glut >> $LOG 2>&1; gl_last=""
      else gl_last=$st; fi
    fi
  fi

  echo "$t $cc_trip $cs_trip" > $D/watch.state
  sleep 0.5
done
