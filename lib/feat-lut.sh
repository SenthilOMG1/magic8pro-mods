# feat-lut.sh - your own LUTs in the stock camera, plus the ARRI CINEMA looks catalog.
#   photo filters: 33-pt float LUT slots in /odm/etc/camera/filter/lut/log1|log2 (one .dat each)
#   video looks:   /odm/etc/camera/sw3dlut/log2/dts_mlog2_sdr_<look>*.dat, INPUT is Honor LOG, so a
#                  Rec.709 .cube is composed with the phone's own sdr_restore.dat first
#   looks catalog: ARRI CINEMA lists looks from luttemplete/masterDescription.xml, which the
#                  Magic 8 Pro lacks; a copy of the phone's luttemplete with that file added is mounted
# Saved LUTs live in $DATA/lut and are re-mounted by `mods apply` / at boot.
ODM_LUT=/odm/etc/camera/filter/lut
VLUT=/odm/etc/camera/sw3dlut/log2
TPL=/product_h/etc/camera/luttemplete
LUTS=$DATA/lut
# camera name : effect id suffix : dts file look name
VLOOKS="CLASSIC:1:classic BRAVURA:2:bravura DAZZLING:3:dazzling NOSTALGIA:4:nostalgia PURE:5:pure GLOOMY:6:gloomy FOCUS:7:focus SUNSPLASH:8:sunsplash"
VTITLES="Classic StrongCold Vivid Soft Pure Gloomy Infrared StrongWarm"   # luttemplete folder per look, same order
# ARRI looks (camera app titles, slot 1..8): ALEXA (= ARRI K1S1), Aesthetic, Vintage, Nostalgic, Analog,
# Vibrant, Pastel, B&W. Their LUTs (<title>_sdr.dat / _hdr.dat, Honor LOG in) + thumbs/<title>.jpg live in
# $DATA/lut/arri (made by the arrilooks generator); when present they replace the Pro movie looks.
ARRI_TITLES="Alexa Film3110 Film3411 Analog3220 Analog3221 Vibrant Pastel BAndW"
ARRI=$DATA/lut/arri
arri_ready() { for t in $ARRI_TITLES; do [ -s "$ARRI/${t}_sdr.dat" ] && [ -s "$ARRI/${t}_hdr.dat" ] || return 1; done; }
arri_mount() {  # ARRI look LUTs on the 8 HAL slots (sdr + hdr); a slot with your own `lut video` file wins
  set -- $VLOOKS
  for t in $ARRI_TITLES; do d=${1##*:}; shift
    [ -f "$LUTS/video/$d.dat" ] && continue
    for f in $(ls "$VLUT" 2>/dev/null | grep "^dts_mlog2_sdr_${d}_"); do bind "$ARRI/${t}_sdr.dat" "$VLUT/$f" u:object_r:vendor_configs_file:s0; done
    for f in $(ls "$VLUT" 2>/dev/null | grep "^dts_mlog2_hdr_${d}_"); do bind "$ARRI/${t}_hdr.dat" "$VLUT/$f" u:object_r:vendor_configs_file:s0; done
  done
}
arri_umount() { for f in $(ls "$VLUT" 2>/dev/null | grep "^dts_mlog2_"); do umount_all "$VLUT/$f"; done; }

lut_slot_mount() {  # slot
  for d in log1 log2; do f=$ODM_LUT/$d/$1.dat; [ -f "$f" ] || continue
    bind "$LUTS/$1.dat" "$f" u:object_r:vendor_configs_file:s0 || return 1; done
}
lut_slot_umount() { for d in log1 log2; do umount_all "$ODM_LUT/$d/$1.dat"; done; }

vlook_dts() {  # camera look name (any case) -> dts name
  q=$(echo "$1" | tr 'a-z' 'A-Z')
  for e in $VLOOKS; do [ "${e%%:*}" = "$q" ] && { echo "${e##*:}"; return 0; }; done; return 1
}
video_files() { ls "$VLUT" 2>/dev/null | grep "^dts_mlog2_sdr_$1_" | sed "s|^|$VLUT/|"; }
video_mount() {
  for f in $(video_files "$1"); do bind "$LUTS/video/$1.dat" "$f" u:object_r:vendor_configs_file:s0 || return 1; done
}
video_umount() { for f in $(video_files "$1"); do umount_all "$f"; done; }

looks_on() {
  [ -d "$TPL" ] || { echo "no $TPL on this firmware"; return 1; }
  mnt "$TPL" && umount_all "$TPL"
  C=$LUTS/luttemplete
  if [ ! -d "$C" ]; then   # ~50 MB, once; via a temp name so an interrupted copy is never reused
    mkdir -p "$LUTS"; rm -rf "$C.part"; cp -a "$TPL" "$C.part" && mv "$C.part" "$C" || { rm -rf "$C.part"; return 1; }
  fi
  if arri_ready; then T=$ARRI_TITLES; else T=$VTITLES; fi
  if on arrilut; then glut_make "$C"; else : > "$GLUT_LIST"; rm -rf "$C"/GLUT*; fi   # before the xml: it lists them
  catalog_write "$C"
  mkdir -p "$C/LOGC3/masterLut"
  cp "$TPL"/Original/*/thumbnail_pro.jpg "$C/LOGC3/masterLut/thumbnail.jpg" 2>/dev/null
  for t in $T; do mkdir -p "$C/$t/masterLut"
    if [ -f "$ARRI/thumbs/$t.jpg" ]; then cp "$ARRI/thumbs/$t.jpg" "$C/$t/masterLut/thumbnail.jpg"
    else cp "$TPL/$t/8bit/thumbnail.jpg" "$C/$t/masterLut/thumbnail.jpg" 2>/dev/null; fi; done
  chmod -R a+rX "$C"
  bind "$C" "$TPL" u:object_r:system_file:s0
}
looks_off() { umount_all "$TPL"; }

catalog_write() {  # dir -> masterDescription.xml: LOGC3 + ARRI looks (+ Gallery LUTs + Add tile with arrilut)
  # with arrilut the old Magic 8 Pro movie looks (VTITLES) are never listed, only real ARRI ones
  if arri_ready; then _T=$ARRI_TITLES; elif on arrilut; then _T=""; else _T=$VTITLES; fi
  { echo '<?xml version="1.0" encoding="UTF-8"?>'; echo '<Config>'; echo '    <version>4.0</version>'
    echo '    <item><title>LOGC3</title><rank>1</rank></item>'
    _i=1; for _t in $_T; do
      echo "    <item><title>$_t</title><sdrValue>2000$_i</sdrValue><hdrValue>1000$_i</hdrValue><rank>$((_i + 1))</rank></item>"
      _i=$((_i + 1)); done
    on arrilut && glut_items $((_i + 1))
    echo '</Config>'; } > "$1/masterDescription.xml.new" && mv "$1/masterDescription.xml.new" "$1/masterDescription.xml"
}

lut_on() {  # re-mount everything saved + the looks catalog
  n=0
  for f in "$LUTS"/*.dat; do [ -f "$f" ] || continue; s=${f##*/}; lut_slot_mount "${s%.dat}" && n=$((n + 1)); done
  for f in "$LUTS"/video/*.dat; do [ -f "$f" ] || continue; s=${f##*/}; video_mount "${s%.dat}" && n=$((n + 1)); done
  looks_on && c="looks catalog on" || c="looks catalog FAILED"
  arri_ready && { arri_mount; c="$c, ARRI looks on the 8 video slots"; }
  ok lut "$n custom LUTs mounted, $c"
}
lut_off() {
  for f in "$LUTS"/*.dat; do [ -f "$f" ] || continue; s=${f##*/}; lut_slot_umount "${s%.dat}"; done
  for f in "$LUTS"/video/*.dat; do [ -f "$f" ] || continue; s=${f##*/}; video_umount "${s%.dat}"; done
  arri_umount
  looks_off
}

# `mods lut ...` - user commands
lut_cmd() {
  case "${1:-list}" in
    list)
      printf "%-18s %s\n" slot state
      for f in "$ODM_LUT"/log1/*.dat; do s=${f##*/}; s=${s%.dat}
        mnt "$f" && st="CUSTOM ($(cat "$LUTS/$s.name" 2>/dev/null))" || st=stock; printf "%-18s %s\n" "$s" "$st"; done
      for e in $VLOOKS; do d=${e##*:}; f=$(video_files "$d" | head -1)
        mnt "$f" && st="CUSTOM ($(cat "$LUTS/video/$d.name" 2>/dev/null))" || st=stock; printf "video %-12s %s\n" "${e%%:*}" "$st"; done ;;
    add)  # add file.cube slot
      [ -f "$2" ] && [ -f "$ODM_LUT/log1/$3.dat" ] || { echo "usage: mods lut add <file.cube> <slot>  (slots: mods lut list)"; return 1; }
      mkdir -p "$LUTS"; tool cube2dat "$2" "$LUTS/$3.dat" >/dev/null || { echo "convert failed"; return 1; }
      echo "${2##*/}" > "$LUTS/$3.name"; lut_slot_mount "$3" && echo "lut: ${2##*/} -> $3 (reselect the filter)" ;;
    video)  # video file.cube LOOK [--raw]
      d=$(vlook_dts "$3") && [ -f "$2" ] || { echo "usage: mods lut video <file.cube> <$(echo $VLOOKS | sed 's/:[^ ]*//g')> [--raw]"; return 1; }
      mkdir -p "$LUTS/video"
      if [ "$4" = --raw ]; then tool cube2dat "$2" "$LUTS/video/$d.dat"
      else tool compose "$VLUT/sdr_restore.dat" "$2" "$LUTS/video/$d.dat"; fi >/dev/null || { echo "convert failed"; return 1; }
      echo "${2##*/}" > "$LUTS/video/$d.name"; video_mount "$d" && echo "lut: ${2##*/} -> video look $3 (reselect the look)" ;;
    rm)
      if d=$(vlook_dts "$2"); then video_umount "$d"; rm -f "$LUTS/video/$d.dat" "$LUTS/video/$d.name"
      else lut_slot_umount "$2"; rm -f "$LUTS/$2.dat" "$LUTS/$2.name"; fi; echo "lut: $2 back to stock" ;;
    export)  # export slot out.cube
      [ -f "$ODM_LUT/log1/$2.dat" ] && [ -n "$3" ] || { echo "usage: mods lut export <slot> <out.cube>"; return 1; }
      tool dat2cube "$ODM_LUT/log1/$2.dat" "$3" "$2" >/dev/null && echo "lut: $2 -> $3" ;;
    test)  # test swap|mono|invert slot
      [ -f "$ODM_LUT/log1/$3.dat" ] || { echo "usage: mods lut test <swap|mono|invert> <slot>"; return 1; }
      mkdir -p "$LUTS"; tool testlut "$2" "$LUTS/$3.dat" >/dev/null || return 1
      echo "test-$2" > "$LUTS/$3.name"; lut_slot_mount "$3" && echo "lut: test-$2 on $3" ;;
    *) echo "mods lut list | add <file.cube> <slot> | video <file.cube> <LOOK> [--raw] | rm <slot|LOOK> | export <slot> <out.cube> | test <swap|mono|invert> <slot>" ;;
  esac
}

lut_status() {
  c=$(grep -c " $ODM_LUT/log1/" /proc/1/mountinfo); v=$(grep -c " $VLUT/dts_mlog2_sdr_" /proc/1/mountinfo)
  echo "$c photo + $v video LUT files custom, looks catalog $(mnt "$TPL" && echo on || echo off)"
}
