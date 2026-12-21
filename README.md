# Magic 8 Pro Mods

A root module (KernelSU / Magisk) for the **HONOR Magic 8 Pro** that lets you switch on only the mods you want.
**Everything starts off.** Pick features on the module's page in the KernelSU manager, or from a root shell.
Your choices are applied immediately and again at every boot, including after a soft reboot.

> Tested on **BKQ-N49, MagicOS 11.0.0.135 (C901E8)** only. On other firmware, the hooks into SystemUI
> and the camera stay disabled unless you allow them (see [Safety](#safety)).
> Not affiliated with or endorsed by HONOR. Use at your own risk.

## Features

| Feature | What it does | How |
|---|---|---|
| `ccblur` | Control centre tiles scroll under a soft frosted edge, like Settings does | SystemUI hook |
| `arri` | ARRI CINEMA / LogC3 mode and lenses in the stock camera, plus hidden camera modes (AI Movie, Smart Zoom, Video Track, star time-lapse) | cameraserver hook |
| `camassist` | ARRI CINEMA monitoring aids that actually draw: False Colour, Zebra and Focus Peaking painted into the viewfinder on the GPU (needs `arri`) | cameraserver hook |
| `arrilut` | The Gallery editor's LogC3 LUTs as ARRI CINEMA looks, previewed live in the viewfinder, plus an *Add LUT* tile that opens Gallery's LUT import page. The recording stays clean LogC3, so the look is a monitoring LUT you apply later in Gallery (needs `arri` + `lut`) | cameraserver + camera app hooks |
| `frontcam` | In third-party camera apps (Instagram, Snapchat, video calls…): front camera at 30–60 fps, high-quality denoise/sharpening, beauty off | cameraserver hook |
| `yoyo` | Extra tools in the YOYO AI Photo Agent | YOYO hook |
| `glog` | Lets the Gallery video editor edit 60 fps LOG C3 clips | editor hook |
| `hiboard` | Lets the HiBoard left screen sign in with a Chinese HONOR ID | one-shot HiBoard hook |
| `bprisk` | Shows the Honor Health *Blood pressure risk* assessment card (Honor watches) in countries HONOR has not enabled it for. Not a medical device or diagnosis: HONOR may not offer it in your country for regulatory reasons | Honor Health hook |
| `gallery` | Gallery Image-to-Video 2.0, live-photo eraser, live-photo collage matting | patched config mount |
| `lut` | Your own `.cube` LUTs as stock-camera photo filters and video looks, plus the ARRI looks catalog | file mounts |
| `logc3sw` | The LogC3 → Rec709 / HLG LUTs the Gallery editor needs for LOG clips | overlay mount |
| `beauty` | Front-camera beauty defaults set to 0, for every camera app | file mounts |
| `bass` | Magic Bass for every app (or only the apps you list) | whitelist mount |
| `props` | Hidden feature switches: camera modes, eye-tracking page turn, AOD on glance, call recording, RAM Turbo… ([list](conf/props.conf)) | system props |
| `game` | Low-latency Wi-Fi while a game-streaming app (Remote Play, Steam Link, Moonlight…) is in front | Wi-Fi lock helper |
| `shizuku` | Starts Shizuku as root if it is installed and not running | service |

Nothing on `/system`, `/odm` or `/product` is modified. Every change is a bind mount or overlay in the
global mount namespace, a system property, or a hook inside a running process. Turning a feature off,
or a reboot without root, gives you stock back.

**No HONOR files are shipped.** Where a mod needs a changed HONOR file (the Gallery config, the beauty
defaults, the Magic Bass list, the LogC3 LUT), the module makes it on your phone from your phone's own
firmware.

## Install

1. A rooted Magic 8 Pro with KernelSU (or KernelSU Next) or Magisk.
2. Download `m8p-mods-vX.Y.Z.zip` from [Releases](../../releases) and install it in the manager.
3. Open the module's page (WebUI) in the KernelSU manager and switch on what you want.

From a root shell, the same thing:

```sh
M=/data/adb/modules/m8p-mods/bin/mods
su -c "$M list"            # every feature, on/off, one line each
su -c "$M on ccblur bass"  # switch features on (saved, applied now and at every boot)
su -c "$M off bass"        # switch off (undone now where possible)
su -c "$M"                 # status: what is on, mounted, hooked
su -c "$M log"             # watcher log
su -c "$M lut help"        # custom LUT commands
```

Your choices and saved files live in `/data/adb/m8p-mods/`: `mods.conf`, `props.conf`, and the
Magic Bass lists `bass-extra-apps.txt` / `bass-skip-apps.txt`.

## How the hooks stay alive

The hooks are eternalized [Frida](https://frida.re) agents (`frida-inject -e`). They live inside the
target process and die with it. One root watcher loop (`lib/watcher.sh`, every 0.5 s) re-injects into
each new process. The module starts it from `service.sh` and from `boot-completed.sh`. The second one also
runs after a soft reboot, which restarts Android but not the kernel and kills every hook.

## Safety

- The watcher never injects into a process that already holds the agent. Two copies of the same hooks recurse and crash the process.
- **SystemUI**: the hook waits 15 s after SystemUI starts. If SystemUI restarts within 5 minutes of a hook, the watcher stops hooking it until `mods apply`. Repeated SystemUI crashes would trigger Android's rescue party.
- **cameraserver**: it is only injected while no camera is streaming. Two quick restarts after a hook switch it off.
- **Apps** (YOYO, video editor, camera) are only injected while they are in front and not frozen. Two camera crashes within 60 s of the `arrilut` hook switch it off until `mods apply`.
- The camera app hook (`arrilut`) uses class names of HONOR Camera 171.0.10.708. On another version it may find nothing; the Gallery LUTs then simply do not appear.
- **Untested firmware**: `ccblur`, `arri` and `frontcam` stay off unless you set `allow_untested=1` in `/data/adb/m8p-mods/mods.conf`.
- **Uninstalling** undoes every mount and prop, then deletes `/data/adb/m8p-mods`.

## Build

```sh
tool/build.sh        # Java helper -> lib/m8ptool.dex (javac + d8 from the Android SDK)
hooks-src/build.sh   # Frida hook bundles -> hooks/*.js (npm install first)
./build-zip.sh       # out/m8p-mods-<version>.zip (downloads frida-inject and checks its sha256)
```

## Licence

MIT for this project's code ([LICENSE](LICENSE)). Third-party parts: [THIRD_PARTY.md](THIRD_PARTY.md).
