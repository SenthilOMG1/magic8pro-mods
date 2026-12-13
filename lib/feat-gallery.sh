# feat-gallery.sh - Gallery: Image-to-Video 2.0, live-photo eraser, live-photo collage matting.
# The phone's own gallery_config.json is patched on the device (4 keys, see M8pTool gallerypatch)
# and the copy is bind-mounted over the read-only original. Nothing of Honor's is shipped.
GAL_T=/product_h/region_comm/oversea/xml/gallery/gallery_config.json
GAL_S=$DATA/gallery/gallery_config.json

gallery_on() {
  [ -f "$GAL_T" ] || { ok gallery "skipped - no $GAL_T on this firmware"; return; }
  mnt "$GAL_T" && { ok gallery "already on"; return; }
  mkdir -p "$DATA/gallery"; rm -f "$GAL_S"
  tool gallerypatch "$GAL_T" "$GAL_S" >/dev/null && [ -s "$GAL_S" ] || { ok gallery "FAILED (patch, or firmware already has it)"; return; }
  chmod 644 "$GAL_S"
  bind "$GAL_S" "$GAL_T" u:object_r:system_file:s0 || { ok gallery "FAILED (mount)"; return; }
  am force-stop com.hihonor.photos
  ok gallery "on (Gallery restarted)"
}

gallery_off() { umount_all "$GAL_T"; am force-stop com.hihonor.photos; }

gallery_status() { mnt "$GAL_T" && echo on || echo off; }
