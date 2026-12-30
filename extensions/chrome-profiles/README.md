# Chrome Profiles for Vicinae

Lists your Google Chrome profiles, most recently used first, and opens a new window in the selected one.
Search matches both the profile name and the name of the Google account signed in to it.

Requires `google-chrome-stable` in `PATH`. Profiles are read from `~/.config/google-chrome/Local State`
(`$XDG_CONFIG_HOME` is respected).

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
