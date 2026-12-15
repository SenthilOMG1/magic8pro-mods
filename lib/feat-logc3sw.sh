# feat-logc3sw.sh - the LUTs the Gallery video editor needs to edit LOG C3 clips
# (sw3dlut/log3/ARRI_LogC3-to-Gamma24_Rec709... and ...HLG...). Both are made on the device:
#   Rec709 = the editor's own asset assets/filters/Honor_LogC3_Rec709.dat (unzipped from its APK)
#   HLG    = generated from ARRI's published LogC3 / AWG3 formulas (M8pTool mkhlg)
#   looks  = optional ARRI Look Library pack ($LSTORE/looks/<ARRI name>.dat, e.g. 3110-Film-A.dat):
#            the editor lists every log3/<name>.dat it knows (made off-device by arrilooks/mkarri.py)
# /odm is read-only and /data is casefold f2fs (overlayfs refuses it), so the extra folder lives
# on a small tmpfs that is overlaid on /odm/etc/camera/sw3dlut.
SW=/odm/etc/camera/sw3dlut
L709=ARRI_LogC3-to-Gamma24_Rec709_D65-v1_33.dat
LHLG=ARRI_LogC3-to-HLG_1K_Rec2020-D65_DW203_v2_33.dat
LSTORE=$DATA/logc3

logc3_make() {  # build the two LUTs once into $LSTORE
  mkdir -p "$LSTORE"
  if [ ! -s "$LSTORE/$L709" ]; then
    apk=$(pm path com.hihonor.videoeditor 2>/dev/null | sed -n 's/^package://p' | head -1)
    [ -n "$apk" ] || return 1
    unzip -p "$apk" assets/filters/Honor_LogC3_Rec709.dat > "$LSTORE/$L709" 2>/dev/null
    [ "$(wc -c < "$LSTORE/$L709")" -eq 431244 ] || { rm -f "$LSTORE/$L709"; return 1; }
  fi
  [ -s "$LSTORE/$LHLG" ] || tool mkhlg "$LSTORE/$LHLG" >/dev/null || return 1
}

logc3sw_on() {
  [ -d "$SW" ] || { ok logc3sw "skipped - no $SW"; return; }
  mnt "$SW" && { ok logc3sw "already mounted"; return; }
  logc3_make || { ok logc3sw "FAILED - could not build the LUTs (video editor missing?)"; return; }
  S=$DATA/logc3sw-tmpfs
  mkdir -p "$S"
  mnt "$S" || $NS mount -t tmpfs -o size=10m,mode=755 logc3sw "$S"
  mkdir -p "$S/log3"; cp "$LSTORE/$L709" "$LSTORE/$LHLG" "$S/log3/"
  cp "$LSTORE"/looks/*.dat "$S/log3/" 2>/dev/null
  chmod 755 "$S" "$S/log3"; chmod 644 "$S"/log3/*; chcon -R u:object_r:vendor_configs_file:s0 "$S"
  $NS mount -t overlay logc3sw -o "lowerdir=$S:$SW" "$SW" && ok logc3sw "mounted" || ok logc3sw "FAILED (overlay)"
}

logc3sw_off() {  # lazy: lut's per-file binds may sit on top of the overlay; re-bind them after
  while mnt "$SW"; do $NS umount -l "$SW" || break; done
  umount_all "$DATA/logc3sw-tmpfs"
  on lut && lut_on >/dev/null
}
