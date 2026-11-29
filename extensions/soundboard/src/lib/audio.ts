import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { RunError, errorMessage, run, which } from "./exec";
import { Prefs, prefs } from "./sounds";

/** Marker in every player's command line, so "stop" can find exactly our processes. */
const MARKER = "vsb-playback";
export const MIX_SINK = "vicinae_soundboard";
export const MIC_SOURCE = "vicinae_soundboard_mic";
const MIC_LABEL = "Soundboard Mic";

type Player = { bin: string; kind: "pw-play" | "paplay" };

function player(): Player {
  const pw = which("pw-play");
  if (pw) return { bin: pw, kind: "pw-play" };
  const pa = which("paplay");
  if (pa) return { bin: pa, kind: "paplay" };
  throw new Error("Neither pw-play (PipeWire) nor paplay (PulseAudio) was found. Install pipewire-bin or pulseaudio-utils.");
}

function percent(value: string | undefined, fallback: number, max: number) {
  const pct = Number.parseFloat(value ?? "");
  const v = Number.isFinite(pct) ? pct / 100 : fallback;
  return Math.min(max, Math.max(0.01, v));
}

const volumeFraction = (p: Prefs) => percent(p.volume, 0.8, 1.5);

/** Level sent into the virtual mic. Below 100% so a loud clip plus your voice doesn't clip. */
const micVolumeFraction = (p: Prefs) => percent(p.micVolume, 0.7, 1);

function playerArgs(pl: Player, file: string, volume: number, target?: string): string[] {
  if (pl.kind === "pw-play") {
    const args = ["--volume", volume.toFixed(2), "-P", JSON.stringify({ "media.name": MARKER })];
    if (target) args.push("--target", target);
    return [...args, file];
  }
  const args = [`--client-name=${MARKER}`, `--volume=${Math.round(volume * 65536)}`];
  if (target) args.push(`--device=${target}`);
  return [...args, file];
}

/**
 * Start a player and resolve once it has either failed fast or is clearly playing.
 *
 * Vicinae's extension manager adopts orphaned processes but never reaps them, so a player that
 * outlives a short-lived command would linger as a zombie. When systemd is available the player
 * runs as a transient user unit instead, which systemd cleans up.
 */
async function startPlayer(pl: Player, args: string[]): Promise<void> {
  const systemdRun = which("systemd-run");
  const systemctl = which("systemctl");
  if (systemdRun && systemctl) {
    // A named unit (not --collect) so a failure stays inspectable for a moment; successful
    // transient units unload by themselves once they finish.
    const unit = `vsb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await run(systemdRun, ["--user", "--quiet", `--unit=${unit}`, "--", pl.bin, ...args]);
    await new Promise((r) => setTimeout(r, 300));
    const state = await run(systemctl, ["--user", "show", "-p", "Result", "--value", `${unit}.service`]).catch(() => "");
    if (state.trim() && state.trim() !== "success") {
      const journal = which("journalctl");
      const log = journal
        ? await run(journal, ["--user", "-u", `${unit}.service`, "-n", "5", "-o", "cat", "--no-pager"]).catch(() => "")
        : "";
      await run(systemctl, ["--user", "reset-failed", `${unit}.service`]).catch(() => undefined);
      const reason = log
        .split("\n")
        .find((l) => /error|failed to open/i.test(l) && !l.includes(".service"));
      throw new Error(reason?.trim() || `${pl.kind} couldn't play this file`);
    }
    return;
  }
  // Without systemd, keep the player as a normal (non-detached) child and wait for it, so it is
  // always reaped by this process. A sound stopped with "Stop Sounds" is not an error: pw-play
  // handles SIGTERM and exits 1 silently, while real failures always print an error message.
  return new Promise((resolve, reject) => {
    let stderr = "";
    const child = spawn(pl.bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr?.on("data", (d) => (stderr += d));
    child.on("error", (e) => reject(e));
    child.on("exit", (code, signal) => {
      const message = stderr.trim();
      if (code === 0 || signal || !message) resolve();
      else reject(new Error(message.split("\n").pop() || `${pl.kind} exited with ${code}`));
    });
  });
}

export async function stopAll(): Promise<void> {
  const pkill = which("pkill");
  if (!pkill) throw new Error("pkill not found, so playing sounds can't be stopped. Install procps.");
  try {
    // Anchor on the player binary so no other process that merely mentions the marker is touched.
    await run(pkill, ["-f", `^(\\S*/)?(pw-play|paplay) .*${MARKER}`]);
  } catch (e) {
    // pkill exits 1 when nothing matched: nothing was playing. Anything else is a real failure.
    if (e instanceof RunError && e.exitCode === 1) return;
    throw e;
  }
}

export async function playFile(file: string, p: Prefs = prefs()): Promise<{ toMic: boolean }> {
  const pl = player();
  await access(file, constants.R_OK).catch(() => {
    throw new Error(`Can't read ${file}`);
  });
  const volume = volumeFraction(p);
  if (p.exclusive) await stopAll();

  let toMic = false;
  if (p.mic) toMic = await ensureVirtualMic();

  const jobs = [startPlayer(pl, playerArgs(pl, file, volume))];
  // Only target the mix sink if it really exists: a missing target silently falls back to the speakers.
  if (toMic) jobs.push(startPlayer(pl, playerArgs(pl, file, micVolumeFraction(p), MIX_SINK)));
  await Promise.all(jobs);
  return { toMic };
}

// ---------- virtual microphone ----------

function pactl() {
  const bin = which("pactl");
  if (!bin) throw new Error("pactl not found. Install pulseaudio-utils (works with PipeWire too).");
  return bin;
}

const shortList = async (bin: string, what: "sinks" | "sources" | "modules") =>
  (await run(bin, ["list", "short", what])).split("\n").filter(Boolean);

export async function virtualMicExists(): Promise<boolean> {
  const bin = which("pactl");
  if (!bin) return false;
  const sinks = await shortList(bin, "sinks");
  return sinks.some((l) => l.split("\t")[1] === MIX_SINK);
}

/** Pick the real microphone to mix in: the default source unless it is ours or a monitor. */
async function realMic(bin: string): Promise<string | undefined> {
  const isUsable = (name: string) => name && name !== MIC_SOURCE && !name.endsWith(".monitor") && !name.startsWith(MIX_SINK);
  const def = (await run(bin, ["get-default-source"])).trim();
  if (isUsable(def)) return def;
  const sources = (await shortList(bin, "sources")).map((l) => l.split("\t")[1]);
  return sources.find((s) => isUsable(s));
}

/**
 * Create (once) a mix sink that carries the real mic + soundboard audio, exposed as a
 * "Soundboard Mic" input. Returns true when the mix sink is ready to receive audio.
 */
export async function ensureVirtualMic(): Promise<boolean> {
  const bin = pactl();
  if (await virtualMicExists()) return true;

  const before = {
    sink: (await run(bin, ["get-default-sink"])).trim(),
    source: (await run(bin, ["get-default-source"])).trim(),
  };
  const mic = await realMic(bin);

  try {
    await run(bin, [
      "load-module",
      "module-null-sink",
      `sink_name=${MIX_SINK}`,
      "sink_properties=device.description=Soundboard-Mix",
    ]);
    if (mic) {
      await run(bin, ["load-module", "module-loopback", `source=${mic}`, `sink=${MIX_SINK}`, "latency_msec=30"]);
    }
    await run(bin, [
      "load-module",
      "module-remap-source",
      `master=${MIX_SINK}.monitor`,
      `source_name=${MIC_SOURCE}`,
      `source_properties=device.description=${MIC_LABEL.replace(" ", "-")}`,
    ]);
  } catch (e) {
    await removeVirtualMic().catch(() => undefined);
    throw new Error(`Couldn't create the virtual mic: ${errorMessage(e)}`);
  } finally {
    // New virtual devices can be promoted to default; put the user's devices back.
    const after = {
      sink: (await run(bin, ["get-default-sink"])).trim(),
      source: (await run(bin, ["get-default-source"])).trim(),
    };
    if (before.sink && after.sink !== before.sink) await run(bin, ["set-default-sink", before.sink]).catch(() => undefined);
    if (before.source && after.source !== before.source)
      await run(bin, ["set-default-source", before.source]).catch(() => undefined);
  }
  return virtualMicExists();
}

/** Unload every module this extension created (matched by our device names). */
export async function removeVirtualMic(): Promise<number> {
  const bin = pactl();
  const modules = await shortList(bin, "modules");
  const ours = modules.filter((l) => l.includes(MIX_SINK)).map((l) => l.split("\t")[0]);
  // Unload loopback/remap before the sink they depend on (higher ids were loaded later).
  for (const id of ours.sort((a, b) => Number(b) - Number(a))) {
    await run(bin, ["unload-module", id]).catch(() => undefined);
  }
  return ours.length;
}
