# Chrome Profiles for Vicinae

Lists your Google Chrome and Chromium profiles, most recently used first, and opens a new window in the
selected one. Search matches both the profile name and the name of the Google account signed in to it.

## Supported browsers

Chrome (Stable, Beta, Dev and Canary) and Chromium, on Linux, macOS and Windows. Only installed browsers
are listed:

- **Linux**: the browser's command, such as `google-chrome-stable` or `chromium`, must be in `PATH`.
  Flatpak and Snap browsers that keep their data outside `~/.config` are not supported.
- **macOS**: the app must be in `/Applications` or `~/Applications`.
- **Windows**: the browser must be in its default install location.

Profiles are read from the browser's default data directory.

## Keyboard shortcut

Bind the deeplink to open the profile list directly.

Hyprland:

```lua
hl.bind("ALT + B", hl.dsp.exec_cmd("vicinae vicinae://launch/@coffebar/store.vicinae.chrome-profiles/open-profile?toggle=true"))
```

i3:

```
bindsym Mod1+b exec --no-startup-id vicinae vicinae://launch/@coffebar/store.vicinae.chrome-profiles/open-profile?toggle=true
```
