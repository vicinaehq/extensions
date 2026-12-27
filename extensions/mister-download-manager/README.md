# Mister Download Manager for Vicinae

Add, follow and control downloads in [Mister Download Manager](https://github.com/anefzaoui/misterdownloadmanager) (MDM) from the launcher. It works on Linux, macOS and Windows.

**Downloads** lists everything in MDM with live progress. The panel beside the list shows MDM's green progress bar and a strip with how far each connection has got, in the colours of your Vicinae theme. Enter opens, pauses, resumes or retries the selected download, depending on its state. The other actions are in the actions menu.

**Add Download** takes one or more links, with a folder, file name, category and queue. It starts with any links on the clipboard.

**Quick Download** starts the link you type, select or copy, in that order.

**Download Queues** shows each queue and starts or stops it. **Pause All Downloads** and **Resume All Downloads** act on the whole list.

**Download Status** shows the running downloads and speed beside its name in the launcher. It updates every 30 seconds.

## Setup

1. Install MDM and start it once.
2. Open **Downloads**. If MDM's automation API is off, press Enter to switch it on.

Adding downloads works with the API off. The list, the queues and pausing need it. The extension talks to MDM on this computer only, using the port and token MDM writes to its data folder.

If MDM isn't found, set **MDM Program** in the extension settings. For a portable copy, set **MDM Data Folder** to the `data` folder beside the program.

## Removing and deleting

**Remove from List** keeps the file. **Delete File** removes the file too, and asks first.

## Build

```
npm install
npx vici build -o ~/.local/share/vicinae/extensions/mdm-native
```

## Credits

The logo is MDM's, by Ahmed Nefzaoui. The file pictures come from the [Tango Icon Theme](http://tango.freedesktop.org), which is in the public domain. The action icons are drawn from [Lucide](https://lucide.dev), under the ISC licence.
