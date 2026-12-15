// painter.js - ARRI CINEMA monitoring aids + Gallery-LUT preview drawn natively into the viewfinder
// (cameraserver, GPU). Staged inside an IIFE after arrics.js in cs.js (`mods`), so names stay local.
// The app sends FalseColorEnable / ZebraEnable+ZebraThreshold / FocusPeakingEnable+Threshold in its
// requests (the M9PM HAL paints them; the M8P HAL ignores them). We read those requests, and in
// Camera3OutputStream::queueBufferToConsumer we draw into each finished PREVIEW buffer before it
// reaches the screen. The buffers are Qualcomm UBWC NV12 (0x7fa30c06), so the CPU cannot touch them:
// they are imported as EGLImages and written by the GPU through GL_EXT_YUV_target.
// Never touched: recording / encoder / CPU-read buffers (usage filter), non-ARRI modes.
// Gallery LUTs (monitoring LUT): the looks list holds the Gallery LogC3 LUTs as effect ids 21001+i (sdr) /
// 11001+i (hdr). The HAL has no such looks, so such a request is rewritten to exactly what "LOGC3, no look"
// sends (movieEffectMode 20000, logModeEnable 0): the HAL and the recording stay clean LogC3, and the
// preview gets LUT i (/data/local/tmp/mods/vc/glut/<i>.lut, 33^3 float RGB, made by `m8ptool glut`).
// Prop debug.painter: 0 off, 1 read-only stats, 2 paint (default). debug.painter.range: auto|full|limited.
// debug.painter.lut 0 = never apply Gallery LUTs.
"use strict";
const t0 = Date.now();
const alog = new NativeFunction(Process.getModuleByName("liblog.so").getExportByName("__android_log_write"), "int", ["int", "pointer", "pointer"]);
const ALOG_TAG = Memory.allocUtf8String("m8p-painter");
function log(s) {   // console (manual injection) + logcat -s m8p-painter (the watcher's eternal agent)
  const m = ((Date.now() - t0) / 1000).toFixed(2) + "s " + s;
  console.log(m);
  try { alog(4, ALOG_TAG, Memory.allocUtf8String(m)); } catch (e) { }
}

// ---------------- request state (what the app asked for) ----------------
const meta = Process.getModuleByName("libcamera_metadata.so");
const client = Process.getModuleByName("libcamera_client.so");
const libc = Process.getModuleByName("libc.so");
const findEntry = new NativeFunction(meta.getExportByName("find_camera_metadata_ro_entry"), "int", ["pointer", "uint32", "pointer"]);
const propGet = new NativeFunction(libc.getExportByName("__system_property_get"), "int", ["pointer", "pointer"]);
const T = { scene: 0x80800001, arri: 0x80820171, log: 0x808201bf, fc: 0x808201c0, zebra: 0x808202cf,
  zthr: 0x808202d0, peak: 0x808202ca, pthr: 0x808202cb, fx: 0x808201bd };
const S = { scene: 0, arri: 0, log: 0, fc: 0, zebra: 0, zmode: 2, zh: 100, zm: 38, peak: 0, pthr: 0, glut: 0 };
const GLUT_MAX = 32;
function glutIndex(id) {   // effect id -> Gallery LUT index (1..32), else 0
  const i = id >= 21001 && id <= 21000 + GLUT_MAX ? id - 21000 : id >= 11001 && id <= 11000 + GLUT_MAX ? id - 11000 : 0;
  return i;
}
function wr(buf, tag, v) {  // overwrite the first value of a present entry in place
  if (findEntry(buf, tag, rent) !== 0) return;
  const type = rent.add(12).readU8(), p = rent.add(24).readPointer();
  if (type === 0) p.writeU8(v); else p.writeS32(v);
}
const rent = Memory.alloc(32);
function rd(buf, tag) {   // -> array of numbers, or null if absent
  if (findEntry(buf, tag, rent) !== 0) return null;
  const type = rent.add(12).readU8(), cnt = rent.add(16).readU64().toNumber(), p = rent.add(24).readPointer();
  const r = [];
  for (let i = 0; i < Math.min(cnt, 4); i++) r.push(type === 0 ? p.add(i).readU8() : p.add(i * 4).readS32());
  return r;
}
let lastState = "";
const hReq = Interceptor.attach(client.getExportByName("_ZN7android14CameraMetadata14readFromParcelERKNS_6ParcelEPP15camera_metadata"), {
  onEnter(a) { this.out = a[1]; },
  onLeave(r) {
    try {
      if (r.toInt32() !== 0 || this.out.isNull()) return;
      const buf = this.out.readPointer(); if (buf.isNull()) return;
      const sc = rd(buf, T.scene); if (!sc) return;              // not a camera-app request
      S.scene = sc[0];
      const ar = rd(buf, T.arri); S.arri = ar ? ar[0] : 0;
      if (S.scene !== 89) { S.fc = S.zebra = S.peak = S.glut = 0; }
      else {                                                       // absent tag = unchanged
        let v;
        if ((v = rd(buf, T.fx))) {
          S.glut = glutIndex(v[0]);
          // HAL sees plain LOGC3 for a Gallery LUT, the Add tile, and (arrilut) any id that is not
          // LOGC3 or one of the 8 ARRI looks (e.g. the 30001 fallback for a look no longer listed)
          const arriLook = (v[0] >= 20000 && v[0] <= 20008) || (v[0] >= 10000 && v[0] <= 10008);
          if (S.glut || v[0] % 1000 === 99 || (ONLY && !arriLook)) { wr(buf, T.fx, 20000); wr(buf, T.log, 0); }
        }
        if ((v = rd(buf, T.log))) S.log = v[0];
        if ((v = rd(buf, T.fc))) S.fc = v[0];
        if ((v = rd(buf, T.zebra))) S.zebra = v[0];
        if ((v = rd(buf, T.zthr)) && v.length >= 3) { S.zmode = v[0]; S.zh = v[1]; S.zm = v[2]; }
        if ((v = rd(buf, T.peak))) S.peak = v[0];
        if ((v = rd(buf, T.pthr))) S.pthr = v[0];
      }
      const s = JSON.stringify(S);
      if (s !== lastState) { lastState = s; log("state " + s); }
    } catch (e) { log("req err " + e); }
  }
});

// ---------------- props ----------------
const pb = Memory.alloc(92);
function prop(name, def) { const n = Memory.allocUtf8String(name); propGet(n, pb); const v = pb.readUtf8String(); return v ? v : def; }
let lutLoaded = 0, lutBad = {};
let MODE = 2, RANGE = "auto", LUTON = 1, ONLY = 0, GEN = "", propTick = 0;
function readProps() {
  MODE = parseInt(prop("debug.painter", "2")) || 0; RANGE = prop("debug.painter.range", "auto");
  LUTON = prop("debug.painter.lut", "1") === "0" ? 0 : 1;
  ONLY = prop("debug.arrilut.only", "0") === "1" ? 1 : 0;
  const g = prop("debug.arrilut.gen", "");
  if (g !== GEN) { GEN = g; lutLoaded = 0; lutBad = {}; }   // Gallery LUT files were rebuilt
}
readProps();

// ---------------- EGL / GLES ----------------
const egl = Module.load("libEGL.so"), gles = Module.load("libGLESv2.so");
function E(n, r, a) { return new NativeFunction(egl.getExportByName(n), r, a); }
function G(n, r, a) { return new NativeFunction(gles.getExportByName(n), r, a); }
const eglGetDisplay = E("eglGetDisplay", "pointer", ["pointer"]);
const eglInitialize = E("eglInitialize", "int", ["pointer", "pointer", "pointer"]);
const eglBindAPI = E("eglBindAPI", "int", ["uint"]);
const eglChooseConfig = E("eglChooseConfig", "int", ["pointer", "pointer", "pointer", "int", "pointer"]);
const eglCreateContext = E("eglCreateContext", "pointer", ["pointer", "pointer", "pointer", "pointer"]);
const eglCreatePbufferSurface = E("eglCreatePbufferSurface", "pointer", ["pointer", "pointer", "pointer"]);
const eglMakeCurrent = E("eglMakeCurrent", "int", ["pointer", "pointer", "pointer", "pointer"]);
const eglGetError = E("eglGetError", "int", []);
const eglQueryString = E("eglQueryString", "pointer", ["pointer", "int"]);
const eglGetProcAddress = E("eglGetProcAddress", "pointer", ["pointer"]);
function X(n, r, a) { const p = eglGetProcAddress(Memory.allocUtf8String(n)); if (p.isNull()) throw new Error("no " + n); return new NativeFunction(p, r, a); }
const eglCreateImageKHR = X("eglCreateImageKHR", "pointer", ["pointer", "pointer", "uint", "pointer", "pointer"]);
const eglDestroyImageKHR = X("eglDestroyImageKHR", "int", ["pointer", "pointer"]);
const glEGLImageTargetTexture2DOES = X("glEGLImageTargetTexture2DOES", "void", ["uint", "pointer"]);
const glGetString = G("glGetString", "pointer", ["uint"]);
const glGetError = G("glGetError", "uint", []);
const glGenTextures = G("glGenTextures", "void", ["int", "pointer"]);
const glDeleteTextures = G("glDeleteTextures", "void", ["int", "pointer"]);
const glBindTexture = G("glBindTexture", "void", ["uint", "uint"]);
const glTexParameteri = G("glTexParameteri", "void", ["uint", "uint", "int"]);
const glTexStorage2D = G("glTexStorage2D", "void", ["uint", "int", "uint", "int", "int"]);
const glTexImage3D = G("glTexImage3D", "void", ["uint", "int", "int", "int", "int", "int", "int", "uint", "uint", "pointer"]);
const glGenFramebuffers = G("glGenFramebuffers", "void", ["int", "pointer"]);
const glDeleteFramebuffers = G("glDeleteFramebuffers", "void", ["int", "pointer"]);
const glBindFramebuffer = G("glBindFramebuffer", "void", ["uint", "uint"]);
const glFramebufferTexture2D = G("glFramebufferTexture2D", "void", ["uint", "uint", "uint", "uint", "int"]);
const glCheckFramebufferStatus = G("glCheckFramebufferStatus", "uint", ["uint"]);
const glViewport = G("glViewport", "void", ["int", "int", "int", "int"]);
const glCreateShader = G("glCreateShader", "uint", ["uint"]);
const glShaderSource = G("glShaderSource", "void", ["uint", "int", "pointer", "pointer"]);
const glCompileShader = G("glCompileShader", "void", ["uint"]);
const glGetShaderiv = G("glGetShaderiv", "void", ["uint", "uint", "pointer"]);
const glGetShaderInfoLog = G("glGetShaderInfoLog", "void", ["uint", "int", "pointer", "pointer"]);
const glCreateProgram = G("glCreateProgram", "uint", []);
const glAttachShader = G("glAttachShader", "void", ["uint", "uint"]);
const glLinkProgram = G("glLinkProgram", "void", ["uint"]);
const glGetProgramiv = G("glGetProgramiv", "void", ["uint", "uint", "pointer"]);
const glGetProgramInfoLog = G("glGetProgramInfoLog", "void", ["uint", "int", "pointer", "pointer"]);
const glUseProgram = G("glUseProgram", "void", ["uint"]);
const glGetUniformLocation = G("glGetUniformLocation", "int", ["uint", "pointer"]);
const glUniform1i = G("glUniform1i", "void", ["int", "int"]);
const glUniform1f = G("glUniform1f", "void", ["int", "float"]);
const glActiveTexture = G("glActiveTexture", "void", ["uint"]);
const glDrawArrays = G("glDrawArrays", "void", ["uint", "int", "int"]);
const glDisable = G("glDisable", "void", ["uint"]);
const glFinish = G("glFinish", "void", []);
const glReadPixels = G("glReadPixels", "void", ["int", "int", "int", "int", "uint", "uint", "pointer"]);

const GL_TEXTURE_2D = 0x0DE1, GL_TEX_EXT = 0x8D65, GL_FB = 0x8D40, GL_COLOR0 = 0x8CE0, GL_FB_COMPLETE = 0x8CD5;
const GL_NEAREST = 0x2600, GL_MIN = 0x2801, GL_MAG = 0x2800, GL_WRAP_S = 0x2802, GL_WRAP_T = 0x2803, GL_CLAMP = 0x812F;
const GL_RGBA8 = 0x8058, GL_RGBA = 0x1908, GL_UBYTE = 0x1401, GL_TRIANGLES = 4, GL_TEXTURE0 = 0x84C0;
const GL_TEXTURE_3D = 0x806F, GL_LINEAR = 0x2601, GL_WRAP_R = 0x8072, GL_RGB16F = 0x881B, GL_RGB = 0x1907, GL_FLOAT = 0x1406;
const NOCTX = ptr(0), NOSURF = ptr(0);

const VS = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
// pass 1: raw YUV of the camera buffer -> scratch RGBA8 (r=Y g=U b=V)
const FS_COPY = `#version 300 es
#extension GL_EXT_YUV_target : require
precision highp float;
uniform __samplerExternal2DY2YEXT src;
in vec2 uv; out vec4 o;
void main() { o = vec4(texture(src, uv).rgb, 1.0); }`;
// pass 2: scratch -> camera buffer, with the aids drawn in (written as YUV)
const FS_PAINT = `#version 300 es
#extension GL_EXT_YUV_target : require
precision highp float;
uniform sampler2D tmp;
uniform highp sampler3D lut;
uniform int fc, zmode, frame, limited, zebra, uselut;
uniform float zh, zmid, thr;
in vec2 uv;
layout(yuv) out vec4 o;
float lev(float y) { return limited == 1 ? clamp((y * 255.0 - 16.0) / 219.0, 0.0, 1.0) : y; }
float ycode(float v) { return limited == 1 ? (16.0 + v * 219.0) / 255.0 : v; }
vec3 yuv(vec3 rgb) { return limited == 1 ? rgb_2_yuv(rgb, itu_709) : rgb_2_yuv(rgb, itu_601_full_range); }
vec3 falsecolour(float v) {           // ARRI ALEXA false colour on the video level (0..1)
  if (v < 0.025) return vec3(0.50, 0.0, 0.50);              // purple  black clip
  if (v < 0.04)  return vec3(0.0, 0.24, 1.0);               // blue    just above black
  if (v >= 0.38 && v <= 0.42) return vec3(0.0, 0.71, 0.0); // green   18 % grey
  if (v >= 0.52 && v <= 0.56) return vec3(1.0, 0.43, 0.71);// pink    one stop over grey / skin
  if (v >= 0.99) return vec3(1.0, 0.0, 0.0);                // red     clipped
  if (v >= 0.97) return vec3(1.0, 1.0, 0.0);                // yellow  just below clip
  return vec3(v * 0.75);                                    // rest: darker greyscale
}
float L(ivec2 p, ivec2 m) { return texelFetch(tmp, clamp(p, ivec2(0), m), 0).r; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(tmp, 0) - 1;
  vec3 c = texelFetch(tmp, p, 0).rgb;
  float v = lev(c.r);
  vec3 base = c;
  if (uselut == 1) {                    // monitoring LUT: LogC3 RGB -> display RGB (33^3, texel centres)
    vec3 rgb = clamp(limited == 1 ? yuv_2_rgb(c, itu_709) : yuv_2_rgb(c, itu_601_full_range), 0.0, 1.0);
    base = yuv(clamp(texture(lut, rgb * (32.0 / 33.0) + 0.5 / 33.0).rgb, 0.0, 1.0));
  }
  vec3 outc = fc == 1 ? yuv(falsecolour(v)) : base;
  if (zebra == 1) {
    bool hiOn = (zmode == 0 || zmode == 2) && zh > 0.0, miOn = (zmode == 1 || zmode == 2) && zmid > 0.0;
    if (hiOn && v >= zh && (((p.x + p.y + frame) >> 2) & 1) == 1) outc = vec3(ycode(1.0), 0.5, 0.5);
    else if (miOn && abs(v - zmid) <= 0.025 && (((p.x - p.y + 4096 - frame) >> 2) & 1) == 1) outc = yuv(vec3(0.0, 1.0, 1.0));
  }
  if (thr > 0.0) {
    float a = L(p + ivec2(-1, -1), m), b = L(p + ivec2(0, -1), m), cc = L(p + ivec2(1, -1), m);
    float d = L(p + ivec2(-1, 0), m), f = L(p + ivec2(1, 0), m);
    float g = L(p + ivec2(-1, 1), m), h = L(p + ivec2(0, 1), m), i = L(p + ivec2(1, 1), m);
    float gx = (cc + 2.0 * f + i) - (a + 2.0 * d + g), gy = (g + 2.0 * h + i) - (a + 2.0 * b + cc);
    if (abs(gx) + abs(gy) > thr) outc = yuv(vec3(1.0, 0.0, 0.0));
  }
  o = vec4(outc, 1.0);
}`;

let G0 = null, failed = false, frame = 0, statFrames = 0, autoLimited = 1;
function fail(why) { failed = true; log("PAINTER OFF: " + why); }
function shader(type, src) {
  const s = glCreateShader(type), sp = Memory.alloc(8), str = Memory.allocUtf8String(src);   // keep str alive
  sp.writePointer(str);
  glShaderSource(s, 1, sp, NULL); glCompileShader(s);
  const ok = Memory.alloc(4); glGetShaderiv(s, 0x8B81, ok);
  if (!ok.readS32()) { const b = Memory.alloc(2048); glGetShaderInfoLog(s, 2048, NULL, b); throw new Error("shader: " + b.readCString()); }
  return s;
}
function program(fs) {
  const p = glCreateProgram(); glAttachShader(p, shader(0x8B31, VS)); glAttachShader(p, shader(0x8B30, fs)); glLinkProgram(p);
  const ok = Memory.alloc(4); glGetProgramiv(p, 0x8B82, ok);
  if (!ok.readS32()) { const b = Memory.alloc(2048); glGetProgramInfoLog(p, 2048, NULL, b); throw new Error("link: " + b.readCString()); }
  return p;
}
function attrs(list) { const m = Memory.alloc(list.length * 4); list.forEach((v, i) => m.add(i * 4).writeS32(v)); return m; }
function initGL() {
  const dpy = eglGetDisplay(ptr(0));
  if (!eglInitialize(dpy, NULL, NULL)) throw new Error("eglInitialize " + eglGetError().toString(16));
  eglBindAPI(0x30A0);
  const cfg = Memory.alloc(8), n = Memory.alloc(4);
  if (!eglChooseConfig(dpy, attrs([0x3040, 0x40, 0x3033, 1, 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3038]), cfg, 1, n) || n.readS32() < 1)
    throw new Error("eglChooseConfig");
  const ctx = eglCreateContext(dpy, cfg.readPointer(), NOCTX, attrs([0x3098, 3, 0x3038]));
  if (ctx.isNull()) throw new Error("eglCreateContext " + eglGetError().toString(16));
  const surf = eglCreatePbufferSurface(dpy, cfg.readPointer(), attrs([0x3057, 1, 0x3056, 1, 0x3038]));
  if (!eglMakeCurrent(dpy, surf, surf, ctx)) throw new Error("eglMakeCurrent " + eglGetError().toString(16));
  const ext = glGetString(0x1F03).readUtf8String();
  log("GL " + glGetString(0x1F01).readUtf8String() + " | " + glGetString(0x1F02).readUtf8String() + " | YUV_target=" + (ext.indexOf("GL_EXT_YUV_target") >= 0));
  if (ext.indexOf("GL_EXT_YUV_target") < 0) throw new Error("no GL_EXT_YUV_target");
  const copy = program(FS_COPY), paint = program(FS_PAINT);
  const U = {}; ["tmp", "lut", "uselut", "fc", "zmode", "frame", "limited", "zebra", "zh", "zmid", "thr"].forEach(k => U[k] = glGetUniformLocation(paint, Memory.allocUtf8String(k)));
  const g = { dpy, ctx, surf, copy, paint, U, srcLoc: glGetUniformLocation(copy, Memory.allocUtf8String("src")), cache: new Map(), tmp: null };
  glDisable(0x0BE2); glDisable(0x0B71);   // blend, depth
  eglMakeCurrent(dpy, NOSURF, NOSURF, NOCTX);
  return g;
}
function genTex() { const t = Memory.alloc(4); glGenTextures(1, t); return t.readU32(); }
function genFb() { const f = Memory.alloc(4); glGenFramebuffers(1, f); return f.readU32(); }
function params(target) {
  glTexParameteri(target, GL_MIN, GL_NEAREST); glTexParameteri(target, GL_MAG, GL_NEAREST);
  glTexParameteri(target, GL_WRAP_S, GL_CLAMP); glTexParameteri(target, GL_WRAP_T, GL_CLAMP);
}
function dropAll() {
  for (const e of G0.cache.values()) {
    const t = Memory.alloc(4); t.writeU32(e.tex); glDeleteTextures(1, t); t.writeU32(e.fb); glDeleteFramebuffers(1, t);
    eglDestroyImageKHR(G0.dpy, e.img);
  }
  G0.cache.clear();
}
function bufferEntry(anwb, w, h) {
  const nh = anwb.add(96).readPointer();
  const key = anwb.toString() + ":" + nh.toString() + ":" + nh.add(12).readS32();   // + first fd
  let e = G0.cache.get(key);
  if (e) return e;
  if (G0.cache.size >= 24) dropAll();
  const img = eglCreateImageKHR(G0.dpy, NOCTX, 0x3140, anwb, attrs([0x30D2, 1, 0x3038]));
  if (img.isNull()) throw new Error("eglCreateImageKHR " + eglGetError().toString(16));
  const tex = genTex(); glBindTexture(GL_TEX_EXT, tex); glEGLImageTargetTexture2DOES(GL_TEX_EXT, img); params(GL_TEX_EXT);
  const fb = genFb(); glBindFramebuffer(GL_FB, fb); glFramebufferTexture2D(GL_FB, GL_COLOR0, GL_TEX_EXT, tex, 0);
  const st = glCheckFramebufferStatus(GL_FB);
  e = { img, tex, fb, writable: st === GL_FB_COMPLETE };
  if (!e.writable) log("buffer FBO incomplete 0x" + st.toString(16) + " (read-only)");
  G0.cache.set(key, e);
  return e;
}
function scratch(w, h) {
  if (G0.tmp && G0.tmp.w === w && G0.tmp.h === h) return G0.tmp;
  if (G0.tmp) { dropAll(); const t = Memory.alloc(4); t.writeU32(G0.tmp.tex); glDeleteTextures(1, t); t.writeU32(G0.tmp.fb); glDeleteFramebuffers(1, t); }
  const tex = genTex(); glBindTexture(GL_TEXTURE_2D, tex); glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, w, h); params(GL_TEXTURE_2D);
  const fb = genFb(); glBindFramebuffer(GL_FB, fb); glFramebufferTexture2D(GL_FB, GL_COLOR0, GL_TEXTURE_2D, tex, 0);
  if (glCheckFramebufferStatus(GL_FB) !== GL_FB_COMPLETE) throw new Error("scratch FBO incomplete");
  G0.tmp = { w, h, tex, fb };
  log("scratch " + w + "x" + h);
  return G0.tmp;
}
const px = Memory.alloc(64 * 36 * 4);
function stats(t) {   // sample a 64x36 grid of the scratch (Y,U,V) - read-only diagnostics
  glBindFramebuffer(GL_FB, t.fb);
  let ymin = 255, ymax = 0, ysum = 0, umin = 255, umax = 0, n = 0;
  // one full row read per grid row is cheap enough; read a horizontal strip per row
  for (let gy = 0; gy < 36; gy++) {
    glReadPixels(0, Math.floor((gy + 0.5) * t.h / 36), Math.min(t.w, 64), 1, GL_RGBA, GL_UBYTE, px);
    for (let i = 0; i < Math.min(t.w, 64); i++) {
      const y = px.add(i * 4).readU8(), u = px.add(i * 4 + 1).readU8();
      ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); ysum += y; umin = Math.min(umin, u); umax = Math.max(umax, u); n++;
    }
  }
  return { ymin, ymax, yavg: Math.round(ysum / n), umin, umax };
}
let yLo = 255, yHi = 0;

// ---------------- Gallery LUT -> 3D texture ----------------
const cOpen = new NativeFunction(libc.getExportByName("open"), "int", ["pointer", "int", "int"]);
const cRead = new NativeFunction(libc.getExportByName("read"), "long", ["int", "pointer", "long"]);
const cClose = new NativeFunction(libc.getExportByName("close"), "int", ["int"]);
const LUT_BYTES = 33 * 33 * 33 * 3 * 4, lutBuf = Memory.alloc(LUT_BYTES);
let lutTex = 0;
function loadLut(i) {   // -> true when LUT i is in lutTex (GL context current)
  if (lutLoaded === i) return true;
  if (lutBad[i]) return false;
  const path = Memory.allocUtf8String("/data/local/tmp/mods/vc/glut/" + i + ".lut");
  const fd = cOpen(path, 0, 0);
  if (fd < 0) { lutBad[i] = 1; log("glut " + i + ": cannot open"); return false; }
  let got = 0;
  try {
    while (got < LUT_BYTES) { const n = Number(cRead(fd, lutBuf.add(got), LUT_BYTES - got)); if (n <= 0) break; got += n; }
  } finally { cClose(fd); }
  if (got !== LUT_BYTES) { lutBad[i] = 1; log("glut " + i + ": short file " + got); return false; }
  if (!lutTex) lutTex = genTex();
  glActiveTexture(GL_TEXTURE0 + 1); glBindTexture(GL_TEXTURE_3D, lutTex);
  glTexParameteri(GL_TEXTURE_3D, GL_MIN, GL_LINEAR); glTexParameteri(GL_TEXTURE_3D, GL_MAG, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_3D, GL_WRAP_S, GL_CLAMP); glTexParameteri(GL_TEXTURE_3D, GL_WRAP_T, GL_CLAMP);
  glTexParameteri(GL_TEXTURE_3D, GL_WRAP_R, GL_CLAMP);
  glTexImage3D(GL_TEXTURE_3D, 0, GL_RGB16F, 33, 33, 33, 0, GL_RGB, GL_FLOAT, lutBuf);
  glActiveTexture(GL_TEXTURE0);
  const err = glGetError();
  if (err) { lutBad[i] = 1; log("glut " + i + ": upload glError 0x" + err.toString(16)); return false; }
  lutLoaded = i; log("glut " + i + " loaded");
  return true;
}

function paintBuffer(anwb, w, h) {
  if (!eglMakeCurrent(G0.dpy, G0.surf, G0.surf, G0.ctx)) throw new Error("makeCurrent " + eglGetError().toString(16));
  try {
    const e = bufferEntry(anwb, w, h), t = scratch(w, h);
    // pass 1: buffer -> scratch
    glBindFramebuffer(GL_FB, t.fb); glViewport(0, 0, w, h);
    glUseProgram(G0.copy); glActiveTexture(GL_TEXTURE0); glBindTexture(GL_TEX_EXT, e.tex); glUniform1i(G0.srcLoc, 0);
    glDrawArrays(GL_TRIANGLES, 0, 3);
    if (statFrames < 30) {
      const s = stats(t); statFrames++;
      yLo = Math.min(yLo, s.ymin); yHi = Math.max(yHi, s.ymax);
      if (statFrames % 10 === 1 || statFrames === 30) log("stats " + JSON.stringify(s) + " glErr=0x" + glGetError().toString(16));
      if (statFrames === 30) { autoLimited = (yLo >= 12 && yHi <= 240) ? 1 : 0; log("range guess: " + (autoLimited ? "limited" : "full") + " (Y " + yLo + ".." + yHi + ")"); }
      return;                                     // first frames: read only
    }
    if (MODE < 2 || !e.writable) return;
    // pass 2: scratch (+aids) -> buffer
    glBindFramebuffer(GL_FB, e.fb); glViewport(0, 0, w, h);
    glUseProgram(G0.paint); glActiveTexture(GL_TEXTURE0); glBindTexture(GL_TEXTURE_2D, t.tex);
    const U = G0.U, lim = RANGE === "full" ? 0 : RANGE === "limited" ? 1 : autoLimited;
    const useLut = LUTON && S.glut > 0 && loadLut(S.glut);
    if (useLut) { glActiveTexture(GL_TEXTURE0 + 1); glBindTexture(GL_TEXTURE_3D, lutTex); glActiveTexture(GL_TEXTURE0); }
    glUniform1i(U.lut, 1); glUniform1i(U.uselut, useLut ? 1 : 0);
    glUniform1i(U.tmp, 0); glUniform1i(U.fc, S.fc ? 1 : 0); glUniform1i(U.zebra, S.zebra ? 1 : 0);
    glUniform1i(U.zmode, S.zmode); glUniform1i(U.frame, frame & 4095); glUniform1i(U.limited, lim);
    glUniform1f(U.zh, S.zh / 100); glUniform1f(U.zmid, S.zm / 100);
    // level 1 (least sensitive) .. 20 (most): same curve as the old camassist kernel, in 0..1 units
    glUniform1f(U.thr, S.peak && S.pthr > 0 ? (200 - S.pthr * 9) / 255 : 0);
    glDrawArrays(GL_TRIANGLES, 0, 3);
    glFinish();
    const err = glGetError();
    if (err) throw new Error("glError 0x" + err.toString(16));
    if (frame % 300 === 0) log("painted frame " + frame + " " + w + "x" + h);
  } finally {
    eglMakeCurrent(G0.dpy, NOSURF, NOSURF, NOCTX);
  }
}

// ---------------- the buffer hook ----------------
const exe = Process.getModuleByName("cameraserver");
const QB = exe.base.add(0x25a07c);
const insn = Instruction.parse(QB).toString();
if (insn.indexOf("stp x29, x30") < 0) throw new Error("unexpected prologue at queueBufferToConsumer: " + insn);
const UBWC_NV12 = 0x7fa30c06;
const hQB = Interceptor.attach(QB, {
  onEnter(a) {
    if (failed) return;
    try {
      if ((++propTick & 31) === 0) readProps();
      if (MODE === 0 || S.scene !== 89 || !S.arri) return;
      const b = a[2];
      const fmt = b.add(68).readS32(), usage = b.add(104).readU64().toNumber();
      if (fmt !== UBWC_NV12 || (usage & 0x900) === 0 || (usage & 0x10000) || (usage & 0xff)) return;   // preview only
      if (a[3].toInt32() !== -1) return;                       // HAL still writing: leave it
      const want = S.fc || S.zebra || S.peak || (S.glut && LUTON) || statFrames < 30;
      if (!want) return;
      if (!G0) G0 = initGL();
      frame++;
      paintBuffer(b, b.add(56).readS32(), b.add(60).readS32());
    } catch (e) { fail(e.message || String(e)); }
  }
});
const timer = setInterval(() => {
  readProps();
  if (MODE < 0) { clearInterval(timer); hReq.detach(); hQB.detach(); failed = true; log("painter unloaded (debug.painter=-1)"); }
}, 1000);
try { G0 = initGL(); } catch (e) { fail("init: " + (e.message || e)); }
log("painter armed (mode " + MODE + ", gl " + (G0 ? "ready" : "FAILED") + ")");
