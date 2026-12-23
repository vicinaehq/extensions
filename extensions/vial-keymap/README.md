# Vial Keymap

A [Vicinae](https://vicinae.com) extension that shows the keymap of a keyboard running [Vial](https://get.vial.today) firmware. It reads the keymap from the keyboard over USB and draws each layer on the board's real shape, including split halves and angled thumb keys. Nothing is ever written to the keyboard.

![Show Keymap on a Corne, base layer](screenshots/show-keymap.png)

## Show Keymap

The keyboard is read again each time the command opens.

| Keys | Action |
|---|---|
| Enter or Ctrl+L | Next layer |
| Ctrl+H | Previous layer |
| Ctrl+1 … Ctrl+9 | Jump to a layer |
| Ctrl+R | Read the keyboard again |

Vicinae keeps the bare arrow keys for its search field, so layers use Ctrl+H/L instead. In Vicinae's "vim" keybinding mode, Ctrl+H/L are taken for navigation; use Enter and Ctrl+1…9 there.

- **Layers:** numbered 0, 1, 2…, since Vial stores no layer names. Trailing layers that bind nothing are left out.
- **Key legends:**
  - Mod-tap and layer-tap keys show their tap action, with the hold action underneath.
  - Tap-dance keys show the tap and hold actions of their dance.
  - The tri-layer keys (QMK `TL_LOWR` / `TL_UPPR`) read **MO 1** and **MO 2**; layer 3 is active while both are held.
- **Under the board:** the configured tap dances (with the layers that use them), combos and key overrides.
- **Layout options:** keys that only exist under certain options (split space bar, ISO enter…) are drawn as they are currently set on the keyboard.
- **Key colours:** follow Vicinae's light or dark appearance. The **Key Colours** preference (Auto / Light / Dark) overrides it.

If another program (Vial, Vial Web, VIA) talks to the keyboard at the same time, the extension skips the other program's replies. If the traffic doesn't stop, it asks you to close that program.

Everything except the keymap can fail without losing the rest. That means layout options, encoders, tap dances, combos and key overrides; the view says what could not be read.

## Setup: allow access to the keyboard

The extension opens the keyboard's raw HID device (`/dev/hidraw*`). Linux allows only root to open it until a udev rule hands it to the logged-in user. Vial firmware puts `vial:f64c2b3c` in every keyboard's USB serial number, so one rule covers all Vial keyboards:

```
KERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{serial}=="*vial:f64c2b3c*", TAG+="uaccess"
```

Save it as `/etc/udev/rules.d/70-vial.rules`, then reload the rules and replug the keyboard:

```bash
sudo udevadm control --reload && sudo udevadm trigger
```

The file name matters. A `uaccess` tag only takes effect if it is set before systemd's `73-seat-late.rules` runs, so the file must sort before 73. If you already use Vial on Linux, you may have this rule installed from Vial's own instructions.

On NixOS, `services.udev.extraRules` writes to `99-local.rules`, which is too late. Install the rule as its own early file instead:

```nix
services.udev.packages = [
  (pkgs.writeTextFile {
    name = "vial-udev-rules";
    destination = "/etc/udev/rules.d/70-vial.rules";
    text = ''
      KERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{serial}=="*vial:f64c2b3c*", TAG+="uaccess"
    '';
  })
];
```

Without the rule, Show Keymap finds the keyboard but reports that it has no permission to open it, and shows the rule.

Only keyboards with Vial firmware are supported. VIA-only firmware does not carry its own layout, so the extension can't draw it.

## How it works

- `src/hid.ts` finds the keyboard's raw HID interface: a `/sys/class/hidraw/*` device whose report descriptor declares usage page 0xFF60. It exchanges 32-byte reports with it through plain `fs`, so there are no native modules.
- `src/vial.ts` speaks the VIA and Vial protocols, using only read commands:
  - the keymap, layer count, layout options and encoders;
  - the Vial definition (xz-compressed JSON holding the physical layout);
  - Vial's dynamic entries: tap dances, combos and key overrides.
- `src/kle.ts` parses the physical layout, which is in [keyboard-layout-editor](http://www.keyboard-layout-editor.com) format, and applies the layout options.
- `src/keycodes.ts` decodes 16-bit QMK keycodes:
  - single codes are named from `src/keycodes.json`;
  - parametrised ranges (modifiers, mod-tap, layer keys, tap dance, macros) are decoded from QMK's range layout;
  - legends come from `src/legends.ts`.
- `src/render.ts` draws each layer as an SVG, which the command writes to the extension's support directory and shows in a Detail view.

`src/keycodes.json` is generated from the keycode specification in [QMK](https://github.com/qmk/qmk_firmware) (`data/constants/keycodes`) at a pinned commit, keeping only keycode names and values. To regenerate it, you need network access to GitHub:

```bash
npm install
npm run gen-keycodes
```

## Develop

```bash
npm install
npm run dev         # vici develop
npm run build       # vici build: installs into ~/.local/share/vicinae/extensions/vial-keymap
npm run typecheck
```

## Licence

MIT.

`src/kle.ts` adapts the parser from [kle-serial](https://github.com/ijprest/kle-serial), Copyright (c) 2013-2019 Ian Prest, MIT licence; its notice is kept in that file.
