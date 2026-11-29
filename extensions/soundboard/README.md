# Soundboard

A [Vicinae](https://vicinae.com) extension that turns your own sound files into a soundboard. Each sound can get a global hotkey and a quick slot. It can also send the sounds into a virtual microphone so people in voice chat hear them clearly.

The extension ships no sounds. You add your own (see [Where to get sounds](#where-to-get-sounds)).

## Commands

| Command | What it does |
|---|---|
| **Soundboard** | Browse and play your sounds, assign quick slots and global hotkeys |
| **Play Sound** | Play a sound by name (global hotkeys run this one) |
| **Stop Sounds** | Stop everything the soundboard is playing |
| **Browse MyInstants** | Search myinstants.com, play clips straight away and save them to your sound folder |

You can give any of these a desktop shortcut too: find its ID with `vicinae cmd ls | grep soundboard` and bind `vicinae cmd launch <id>`. If you switch between a local build and the store version, the ID changes, so remove and re-add your hotkeys.

### Soundboard keys

| Action | Key |
|---|---|
| Play the selected sound | `Enter` |
| Stop all sounds | `Ctrl+.` |
| Play quick slot 1–9 (whatever is selected) | `Alt+1` … `Alt+9` |
| Assign the selected sound to a quick slot | `Ctrl+L` |
| Set a global hotkey for the selected sound | `Ctrl+G` |
| Reload sounds | `Ctrl+R` |

When the search box is empty, a **Recent** section at the top shows what you played last, whether from the list, a quick slot or a global hotkey. MyInstants clips you played show up there too, played from a kept copy, with **Save to Soundboard** (`Ctrl+S`) to make them permanent; once saved, the Recent entry points at the saved file. Unsaved copies are deleted once they drop out of Recent.

`Ctrl+B` shows everything else: remove hotkeys, the stop-sounds hotkey, virtual mic setup, and opening the sound folder.

### Browse MyInstants keys

| Action | Key |
|---|---|
| Play the clip (into the virtual mic too, when enabled) | `Enter` |
| Save it to your soundboard | `Ctrl+S` |
| Stop all sounds | `Ctrl+.` |

Saved clips go to `<first sound folder>/MyInstants/`.

## Global hotkeys

Choose **Set Global Hotkey…** and type a shortcut such as `ctrl+alt+1`. The extension adds it to your desktop's custom keyboard shortcuts, so it works when Vicinae is closed.

- Supported on **Cinnamon** (tested) and **GNOME** (same mechanism, untested). On other desktops, **Copy Hotkey Command** copies the command so you can bind it yourself.
- The extension refuses shortcuts that your desktop or another custom shortcut already uses.
- Its entries are named `vsb-<id>` (shown as "Soundboard: …"), and it never edits your other shortcuts. Before its first change it backs up your shortcut list to the extension's support folder.
- **Remove All Soundboard Hotkeys** deletes every shortcut it made. Run it before uninstalling.

## Virtual microphone

Turn on **Virtual Microphone** in the preferences, then choose **Set Up Virtual Mic** from the `Ctrl+B` menu. That creates:

- a **Soundboard-Mix** output that carries your real microphone and every sound you play, and
- a **Soundboard-Mic** input that you select as the microphone in Discord, Meet, OBS or a game.

You still hear sounds through your speakers. The devices last until you log out. Playing a sound re-creates them if they are missing. If you change microphones (for example by plugging in a headset), run **Rebuild Virtual Mic** so the new mic is mixed in. **Remove Virtual Mic** unloads everything it created.

If sounds come through choppy or muffled in Google Meet, turn off Meet's **Noise cancellation** (Settings → Audio): it treats sound effects as background noise. If they distort when you talk over them, lower **Mic Volume**.

Requires `pactl` (`pulseaudio-utils`) on PipeWire or PulseAudio.

## Preferences

| Preference | Default | Notes |
|---|---|---|
| Sound Folders | `~/Sounds` | Comma-separated. Subfolders become sections. Scans `.mp3 .wav .ogg .flac .opus` up to 4 levels deep |
| Volume | `80` | Percent, 1–150 |
| Playback | off | Stop the current sound when a new one starts |
| Recent Sounds | `10` | How many recent plays to show at the top; `0` turns it off |
| Virtual Microphone | off | See above |
| Mic Volume | `70` | Level of sounds sent into the virtual mic (1–100). Below 100 leaves room for your voice, so loud clips don't distort |
| Region (Browse MyInstants) | United States | Which popular list to show before you search |

## Where to get sounds

Check each sound's licence before you share recordings that use it.

| Source | Licence | Notes |
|---|---|---|
| [Kenney.nl audio packs](https://kenney.nl/assets) | CC0 | Interface, impact, digital and voice-over packs, direct download |
| [OpenGameArt.org](https://opengameart.org) | Per item | Filter for CC0 |
| [Freesound.org](https://freesound.org) | Per sound (CC0 / CC-BY / CC-BY-NC) | Free account needed to download |
| [Pixabay sound effects](https://pixabay.com/sound-effects/) | Pixabay Content License | Free, no attribution, not CC0 |
| [MyInstants](https://www.myinstants.com) | Not stated | Meme clips. Personal use only, don't redistribute |

## Requirements

- Linux with PipeWire (`pw-play`) or PulseAudio (`paplay`)
- `pactl` for the virtual microphone
- `gsettings` (Cinnamon or GNOME) for global hotkeys

## Development

```sh
npm install
npm run dev     # live reload in a running Vicinae
npm run build   # install into Vicinae
```
