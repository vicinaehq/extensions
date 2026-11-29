import {
  Action,
  ActionPanel,
  Alert,
  Clipboard,
  Form,
  Icon,
  LaunchType,
  List,
  LocalStorage,
  Toast,
  confirmAlert,
  launchCommand,
  open,
  showToast,
  useNavigation,
} from "@vicinae/api";
import { mkdir } from "node:fs/promises";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ensureVirtualMic, playFile, removeVirtualMic, stopAll, virtualMicExists } from "./lib/audio";
import { errorMessage } from "./lib/exec";
import {
  HotkeyTarget,
  SavedHotkey,
  UnsupportedDesktopError,
  argvToCommand,
  assignHotkey,
  bindingArgv,
  displayAccelerator,
  removeAllHotkeys,
  removeHotkey,
  savedHotkeys,
} from "./lib/hotkeys";
import { Sound, prefs, scanSounds, soundFolders } from "./lib/sounds";
import { cachedCopy, saveWithToast as saveInstant } from "./lib/myinstants";
import { RecentEntry, loadRecent, promoteInstant, recordInstantPlay, recordLibraryPlay, removeRecent } from "./lib/recent";

const SLOTS_KEY = "slots";
const SLOT_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
type SlotKey = (typeof SLOT_KEYS)[number];
type Slots = Partial<Record<SlotKey, string>>; // slot -> sound id

const fail = (title: string, e: unknown) => showToast({ style: Toast.Style.Failure, title, message: errorMessage(e) });

async function play(sound: Sound): Promise<boolean> {
  try {
    await playFile(sound.path);
    await recordLibraryPlay(sound);
    return true;
  } catch (e) {
    await fail(`Couldn't play ${sound.name}`, e);
    return false;
  }
}

const stop = () => stopAll().catch((e) => fail("Couldn't stop sounds", e));

async function loadSlots(): Promise<Slots> {
  try {
    return JSON.parse((await LocalStorage.getItem<string>(SLOTS_KEY)) ?? "{}");
  } catch {
    return {};
  }
}

export default function Command() {
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [hotkeys, setHotkeys] = useState<Record<string, SavedHotkey>>({});
  const [slots, setSlots] = useState<Slots>({});
  const [micReady, setMicReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [search, setSearch] = useState("");
  const micEnabled = !!prefs().mic;

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [s, h, sl, mic, rec] = await Promise.all([
        scanSounds(),
        savedHotkeys(),
        loadSlots(),
        virtualMicExists(),
        loadRecent(),
      ]);
      setSounds(s);
      setRecent(rec);
      setHotkeys(h);
      setSlots(sl);
      setMicReady(mic);
    } catch (e) {
      await fail("Couldn't load sounds", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const byId = useMemo(() => new Map(sounds.map((s) => [s.id, s])), [sounds]);
  const sections = useMemo(() => {
    const m = new Map<string, Sound[]>();
    for (const s of sounds) m.set(s.section, [...(m.get(s.section) ?? []), s]);
    return [...m.entries()];
  }, [sounds]);
  const slotOf = (id: string) => SLOT_KEYS.find((k) => slots[k] === id);

  async function playTracked(s: Sound) {
    if (await play(s)) setRecent(await loadRecent());
  }

  async function playInstant(r: Extract<RecentEntry, { kind: "instant" }>) {
    try {
      const i = { name: r.name, mp3: r.mp3, page: r.page };
      const file = await cachedCopy(i); // re-downloads if the kept copy went missing
      await playFile(file);
      await recordInstantPlay(i, file);
      setRecent(await loadRecent());
    } catch (e) {
      await fail(`Couldn't play ${r.name}`, e);
    }
  }

  async function setSlot(slot: SlotKey, sound?: Sound) {
    const next: Slots = { ...slots };
    for (const k of SLOT_KEYS) if (sound && next[k] === sound.id) delete next[k];
    if (sound) next[slot] = sound.id;
    else delete next[slot];
    await LocalStorage.setItem(SLOTS_KEY, JSON.stringify(next));
    setSlots(next);
  }

  async function unbind(target: HotkeyTarget) {
    try {
      await removeHotkey(target);
      setHotkeys(await savedHotkeys());
      await showToast({ style: Toast.Style.Success, title: "Hotkey removed" });
    } catch (e) {
      await fail("Couldn't remove hotkey", e);
    }
  }

  async function copyCommand(target: HotkeyTarget) {
    try {
      await Clipboard.copy(argvToCommand(await bindingArgv(target)));
      await showToast({ style: Toast.Style.Success, title: "Command copied", message: "Bind it to a key in your desktop settings" });
    } catch (e) {
      await fail("Couldn't build the command", e);
    }
  }

  async function setUpMic() {
    try {
      await removeVirtualMic();
      await ensureVirtualMic();
      setMicReady(await virtualMicExists());
      await showToast({
        style: Toast.Style.Success,
        title: "Soundboard Mic ready",
        message: "Pick \"Soundboard Mic\" as the input device in your voice app",
      });
    } catch (e) {
      await fail("Virtual mic", e);
    }
  }

  async function removeMic() {
    try {
      const n = await removeVirtualMic();
      setMicReady(await virtualMicExists());
      await showToast({ style: Toast.Style.Success, title: n ? "Virtual mic removed" : "No virtual mic was loaded" });
    } catch (e) {
      await fail("Virtual mic", e);
    }
  }

  async function clearAllHotkeys() {
    const ok = await confirmAlert({
      title: "Remove all soundboard hotkeys?",
      message: "Every global shortcut this extension created will be deleted from your desktop settings.",
      primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
    });
    if (!ok) return;
    try {
      const n = await removeAllHotkeys();
      setHotkeys({});
      await showToast({ style: Toast.Style.Success, title: `Removed ${n} hotkey${n === 1 ? "" : "s"}` });
    } catch (e) {
      await fail("Couldn't remove hotkeys", e);
    }
  }

  const slotActions = SLOT_KEYS.filter((k) => slots[k] && byId.has(slots[k] as string)).map((k) => {
    const s = byId.get(slots[k] as string) as Sound;
    return (
      <Action
        key={`slot-${k}`}
        title={`Play Slot ${k}: ${s.name}`}
        icon={Icon.SpeakerHigh}
        shortcut={{ modifiers: ["alt"], key: k }}
        onAction={() => playTracked(s)}
      />
    );
  });

  const stopHotkey = hotkeys.stop;
  const boardActions = (
    <>
      <ActionPanel.Section title="Quick Slots">{slotActions}</ActionPanel.Section>
      <ActionPanel.Section title="Soundboard">
        <Action.Push
          title={stopHotkey ? `Change Stop Hotkey (${displayAccelerator(stopHotkey.accel)})` : "Set Stop Hotkey…"}
          icon={Icon.Keyboard}
          target={<HotkeyForm target={{ kind: "stop" }} label="Stop Sounds" onSaved={reload} />}
        />
        {stopHotkey && <Action title="Remove Stop Hotkey" icon={Icon.Trash} onAction={() => unbind({ kind: "stop" })} />}
        {micEnabled && (
          <Action
            title={micReady ? "Rebuild Virtual Mic (use current input)" : "Set Up Virtual Mic"}
            icon={Icon.Microphone}
            onAction={() => setUpMic()}
          />
        )}
        {micEnabled && micReady && (
          <Action title="Remove Virtual Mic" icon={Icon.MicrophoneDisabled} onAction={removeMic} />
        )}
        <Action
          title="Browse MyInstants"
          icon={Icon.Globe01}
          onAction={() => launchCommand({ name: "browse-myinstants", type: LaunchType.UserInitiated })}
        />
        <Action
          title="Open Sound Folder"
          icon={Icon.Folder}
          onAction={async () => {
            const dir = soundFolders()[0];
            await mkdir(dir, { recursive: true });
            await open(dir);
          }}
        />
        <Action title="Reload Sounds" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={reload} />
        {Object.keys(hotkeys).length > 0 && (
          <Action title="Remove All Soundboard Hotkeys" icon={Icon.Trash} style={Action.Style.Destructive} onAction={clearAllHotkeys} />
        )}
      </ActionPanel.Section>
    </>
  );

  const soundItem = (s: Sound, keyPrefix = "", extra?: React.ReactNode) => {
    const slot = slotOf(s.id);
    const hk = hotkeys[s.id];
    const target: HotkeyTarget = { kind: "sound", id: s.id, name: s.name };
    const accessories: List.Item.Accessory[] = [];
    if (hk) accessories.push({ tag: displayAccelerator(hk.accel), tooltip: "Global hotkey" });
    if (slot) accessories.push({ tag: `Slot ${slot}`, tooltip: `Alt+${slot} in this list` });
    return (
      <List.Item
        key={keyPrefix + s.id}
        title={s.name}
        subtitle={keyPrefix ? s.section : undefined}
        icon={keyPrefix ? Icon.Clock : Icon.SpeakerHigh}
        accessories={accessories}
        keywords={[s.section]}
        actions={
          <ActionPanel>
            <ActionPanel.Section>
              <Action title="Play" icon={Icon.Play} onAction={() => playTracked(s)} />
              <Action title="Stop All Sounds" icon={Icon.Stop} shortcut={{ modifiers: ["ctrl"], key: "." }} onAction={stop} />
              <ActionPanel.Submenu title="Assign to Quick Slot" icon={Icon.Hashtag} shortcut={{ modifiers: ["ctrl"], key: "l" }}>
                {SLOT_KEYS.map((k) => {
                  const current = slots[k] ? byId.get(slots[k] as string)?.name : undefined;
                  return <Action key={k} title={`Slot ${k}${current ? ` (now: ${current})` : ""}`} onAction={() => setSlot(k, s)} />;
                })}
                {slot && <Action title="Clear Slot" icon={Icon.Trash} onAction={() => setSlot(slot)} />}
              </ActionPanel.Submenu>
              <Action.Push
                title={hk ? `Change Global Hotkey (${displayAccelerator(hk.accel)})` : "Set Global Hotkey…"}
                icon={Icon.Keyboard}
                shortcut={{ modifiers: ["ctrl"], key: "g" }}
                target={<HotkeyForm target={target} label={s.name} onSaved={reload} />}
              />
              {hk && <Action title="Remove Global Hotkey" icon={Icon.Trash} onAction={() => unbind(target)} />}
              <Action title="Copy Hotkey Command" icon={Icon.CopyClipboard} onAction={() => copyCommand(target)} />
              <Action.ShowInFinder title="Show in File Manager" path={s.path} />
              {extra}
            </ActionPanel.Section>
            {boardActions}
          </ActionPanel>
        }
      />
    );
  };

  const forget = (key: string) => (
    <Action
      title="Remove from Recent"
      icon={Icon.Trash}
      onAction={async () => {
        await removeRecent(key);
        setRecent(await loadRecent());
      }}
    />
  );

  const instantItem = (r: Extract<RecentEntry, { kind: "instant" }>) => (
    <List.Item
      key={r.key}
      title={r.name}
      subtitle="MyInstants (not saved)"
      icon={Icon.Clock}
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            <Action title="Play" icon={Icon.Play} onAction={() => playInstant(r)} />
            <Action title="Stop All Sounds" icon={Icon.Stop} shortcut={{ modifiers: ["ctrl"], key: "." }} onAction={stop} />
            <Action
              title="Save to Soundboard"
              icon={Icon.Download}
              shortcut={{ modifiers: ["ctrl"], key: "s" }}
              onAction={async () => {
                const saved = await saveInstant({ name: r.name, mp3: r.mp3, page: r.page });
                if (saved) await promoteInstant(r.mp3, saved);
                await reload();
              }}
            />
            {r.page && <Action.OpenInBrowser title="Open on MyInstants" url={r.page} />}
            {forget(r.key)}
          </ActionPanel.Section>
          {boardActions}
        </ActionPanel>
      }
    />
  );

  const recentItems = recent.flatMap((r) => {
    if (r.kind === "instant") return [instantItem(r)];
    const s = byId.get(r.id);
    return s ? [soundItem(s, "recent-", forget(r.key))] : [];
  });
  const showRecent = !search.trim() && recentItems.length > 0;

  return (
    <List
      isLoading={loading}
      searchBarPlaceholder="Search sounds..."
      navigationTitle="Soundboard"
      onSearchTextChange={setSearch}
      filtering
    >
      {!loading && sounds.length === 0 && !showRecent && (
        <List.EmptyView
          icon={Icon.Music}
          title="No sounds yet"
          description={`Add .mp3/.wav/.ogg files to ${soundFolders().join(", ")}, or save some from MyInstants.`}
          actions={<ActionPanel>{boardActions}</ActionPanel>}
        />
      )}
      {showRecent && (
        <List.Section title="Recent" subtitle={String(recentItems.length)}>
          {recentItems}
        </List.Section>
      )}
      {sections.map(([section, items]) => (
        <List.Section key={section} title={section} subtitle={String(items.length)}>
          {items.map((s) => soundItem(s))}
        </List.Section>
      ))}
    </List>
  );
}

function HotkeyForm(props: { target: HotkeyTarget; label: string; onSaved: () => void }) {
  const { pop } = useNavigation();
  const [error, setError] = useState<string | undefined>();

  async function submit(values: Form.Values) {
    try {
      const saved = await assignHotkey(props.target, String(values.shortcut ?? ""));
      await showToast({ style: Toast.Style.Success, title: `${displayAccelerator(saved.accel)} → ${props.label}` });
      props.onSaved();
      pop();
    } catch (e) {
      if (e instanceof UnsupportedDesktopError) {
        await Clipboard.copy(argvToCommand(await bindingArgv(props.target)));
        await showToast({ style: Toast.Style.Failure, title: "Desktop not supported", message: `${e.message} The command was copied.` });
        return;
      }
      setError(errorMessage(e));
    }
  }

  return (
    <Form
      navigationTitle={`Global Hotkey: ${props.label}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save Hotkey" icon={Icon.Keyboard} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="shortcut"
        title="Shortcut"
        placeholder="ctrl+alt+1"
        error={error}
        onChange={() => setError(undefined)}
      />
      <Form.Description text="Modifiers: ctrl, alt, shift, super. Keys: a-z, 0-9, f1-f24, kp0-kp9, space, and more. Works system-wide on Cinnamon and GNOME." />
    </Form>
  );
}
