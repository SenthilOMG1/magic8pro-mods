# feat-beauty.sh - zero Honor's front-camera beauty DEFAULTS (skin smoothing, reshaping...).
# Zeroed copies of /odm/etc/camera/BeautyMakeup/front/**/beautyMakeup_params*.xml are made on the
# device and bind-mounted over the originals; the camera provider is restarted to re-read them.
# Only the default strength changes, so beauty sliders inside apps still work.
BSRC=/odm/etc/camera/BeautyMakeup/front
BSTORE=$DATA/beauty

beauty_count() { grep -c " $BSRC/" /proc/1/mountinfo; }

provider_restart() {
  p=$(pidof vendor.qti.camera.provider-service_64); [ -n "$p" ] && kill $p
  i=0; while [ $i -lt 30 ]; do
    n=$(pidof vendor.qti.camera.provider-service_64)
    [ -n "$n" ] && [ "$n" != "$p" ] && { sleep 3; return 0; }
    sleep 0.5; i=$((i + 1))
  done
  return 1
}

beauty_on() {  # "on" = the mod is on = beauty defaults zeroed
  [ -d "$BSRC" ] || { ok beauty "skipped - no $BSRC"; return; }
  want=$(find "$BSRC" -name 'beautyMakeup_params*.xml' | wc -l); n=$(beauty_count)
  [ "$n" -gt 0 ] && [ "$n" -ge "$want" ] && { ok beauty "already off ($n files)"; return; }
  camera_idle || { ok beauty "skipped - a camera is in use (mods apply later)"; return; }
  rm -rf "$BSTORE"
  for f in $(find "$BSRC" -name 'beautyMakeup_params*.xml'); do
    out=$BSTORE/${f#$BSRC/}; mkdir -p "${out%/*}"
    tool beautyzero "$f" "$out" >/dev/null || { ok beauty "FAILED on $f"; return; }
  done
  chmod -R a+rX "$BSTORE"
  for f in $(find "$BSTORE" -name '*.xml'); do
    bind "$f" "$BSRC/${f#$BSTORE/}" u:object_r:vendor_configs_file:s0 || { ok beauty "FAILED (mount)"; return; }
  done
  provider_restart && ok beauty "$(beauty_count) files zeroed (camera provider restarted)" \
                   || ok beauty "$(beauty_count) files zeroed - WARNING: camera provider did not come back"
}

beauty_off() {
  for t in $(find "$BSRC" -name 'beautyMakeup_params*.xml'); do umount_all "$t"; done
  camera_idle && provider_restart || echo "  beauty: camera in use - Honor defaults return when the camera provider next restarts"
}
