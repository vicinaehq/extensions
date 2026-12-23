import fs from "node:fs";
import path from "node:path";
import { useEffect, useMemo, useState } from "react";
import { Action, ActionPanel, Detail, Icon, environment, getPreferenceValues, type Keyboard as Kb } from "@vicinae/api";
import { readKeyboard, type Keyboard } from "./vial";
import { boardKeys } from "./kle";
import { renderLayer, layerUsed } from "./render";
import { describe, modsText, setCustomKeycodes, tapDanceIndex } from "./keycodes";

const IMAGE_WIDTH = 740;

/** Layers are named by number; Vial stores no names. */
function layerNames(kb: Keyboard): string[] {
	return kb.keymap.map((_, i) => String(i));
}

type Preferences = { keyColours: "auto" | "light" | "dark" };

function keyAppearance(): "light" | "dark" {
	const pref = getPreferenceValues<Preferences>().keyColours;
	return pref === "light" || pref === "dark" ? pref : environment.appearance;
}

/** Markdown lists of the tap dances, combos and key overrides the keyboard has configured. */
function extrasMarkdown(kb: Keyboard, names: string[]): string {
	const out: string[] = [];
	const layersUsing = (pred: (c: number) => boolean) =>
		names.filter((_, l) => kb.keymap[l]?.some((row) => row.some(pred)));

	out.push("### Tap dances");
	if (!kb.tapDances.length) out.push("None configured.");
	for (const t of kb.tapDances) {
		const parts = [
			`tap **${describe(t.onTap)}**`,
			t.onHold && `hold **${describe(t.onHold)}**`,
			t.onDoubleTap && `double tap **${describe(t.onDoubleTap)}**`,
			t.onTapHold && `tap then hold **${describe(t.onTapHold)}**`,
		].filter(Boolean);
		const on = layersUsing((c) => tapDanceIndex(c) === t.index);
		const where = on.length ? `on layer${on.length > 1 ? "s" : ""} ${on.join(", ")}` : "not on any key";
		out.push(`- **TD(${t.index})**: ${parts.join(" · ")} · ${t.tappingTerm} ms · _${where}_`);
	}

	out.push("", "### Combos");
	if (!kb.combos.length) out.push("None configured.");
	for (const c of kb.combos) out.push(`- ${c.keys.map((k) => `**${describe(k)}**`).join(" + ")} → **${describe(c.output)}**`);

	out.push("", "### Key overrides");
	if (!kb.keyOverrides.length) out.push("None configured.");
	for (const o of kb.keyOverrides) {
		const mods = modsText(o.triggerMods);
		const allLayers = (o.layers & 0xffff) === 0xffff;
		const layers = allLayers ? "all layers" : `layers ${names.filter((_, l) => o.layers & (1 << l)).join(", ") || "none"}`;
		const extra = [o.negativeMods && `not with ${modsText(o.negativeMods)}`, o.suppressedMods && `drops ${modsText(o.suppressedMods)}`]
			.filter(Boolean)
			.join(", ");
		out.push(
			`- ${mods ? `**${mods}** + ` : ""}**${describe(o.trigger)}** → **${describe(o.replacement)}** · ${layers}` +
				(extra ? ` · ${extra}` : "") +
				(o.enabled ? "" : " · _disabled_"),
		);
	}
	return out.join("\n");
}

/** Write each layer's SVG under supportPath with a fresh name, so Vicinae never shows a cached image. */
function writeImages(svgs: string[]): string[] {
	const dir = path.join(environment.supportPath, "layers");
	fs.mkdirSync(dir, { recursive: true });
	for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { force: true });
	const stamp = Date.now();
	return svgs.map((svg, i) => {
		const file = path.join(dir, `${stamp}-layer${i}.svg`);
		fs.writeFileSync(file, svg);
		return file;
	});
}

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; kb: Keyboard; images: string[] };

export default function ShowKeymap() {
	const [state, setState] = useState<State>({ status: "loading" });
	const [layer, setLayer] = useState(0);
	const [reloads, setReloads] = useState(0);

	useEffect(() => {
		let cancelled = false;
		setState({ status: "loading" });
		readKeyboard()
			.then((kb) => {
				setCustomKeycodes(kb.definition.customKeycodes);
				const keys = boardKeys(kb.definition.layouts.keymap, kb.definition.layouts.labels, kb.layoutOptions);
				const appearance = keyAppearance();
				const svgs = kb.keymap.map((km, l) =>
					renderLayer(keys, { keymap: km, encoders: kb.encoders[l] ?? [], tapDances: kb.tapDances }, appearance),
				);
				const used = kb.keymap.map((km, l) => layerUsed(keys, { keymap: km, encoders: kb.encoders[l] ?? [] }));
				// Drop trailing unused layers; keep gaps so layer numbers stay true.
				const last = used.lastIndexOf(true);
				const images = writeImages(svgs.slice(0, Math.max(1, last + 1)));
				if (!cancelled) setState({ status: "ready", kb: { ...kb, keymap: kb.keymap.slice(0, images.length) }, images });
			})
			.catch((e: unknown) => !cancelled && setState({ status: "error", message: e instanceof Error ? e.message : String(e) }));
		return () => {
			cancelled = true;
		};
	}, [reloads]);

	const names = useMemo(() => (state.status === "ready" ? layerNames(state.kb) : []), [state]);
	const reload = <Action title="Read Keyboard Again" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={() => setReloads((n) => n + 1)} />;

	if (state.status !== "ready") {
		return (
			<Detail
				navigationTitle="Vial Keymap"
				markdown={state.status === "loading" ? "Reading the keyboard…" : `## Could not read the keyboard\n\n${state.message}`}
				actions={<ActionPanel>{reload}</ActionPanel>}
			/>
		);
	}

	const { kb, images } = state;
	const n = images.length;
	const cur = Math.min(layer, n - 1);
	const triLayer = kb.keymap[0]?.some((row) => row.some((c) => c === 0x7c77 || c === 0x7c78));
	const markdown = [
		`![](file://${images[cur]}?raycast-width=${IMAGE_WIDTH})`,
		"",
		`**${kb.name}** · layer ${names.map((nm, i) => (i === cur ? `**[${nm}]**` : nm)).join(" · ")}`,
		"",
		"▽ transparent (falls through to the layer below) · amber text: action while held" +
			(triLayer ? " · MO 1 and MO 2 held together: layer 3" : ""),
		...(kb.warnings.length ? ["", `⚠ Could not read ${kb.warnings.join("; ")}`] : []),
		...(kb.foreignReplies ? ["", `⚠ Another program (Vial Web or vial-gui?) was talking to the keyboard; skipped ${kb.foreignReplies} of its replies. Close it and press Ctrl+R if anything looks wrong.`] : []),
		"",
		extrasMarkdown(kb, names),
	].join("\n");

	return (
		<Detail
			navigationTitle={`${kb.name} — layer ${names[cur]}`}
			markdown={markdown}
			actions={
				<ActionPanel>
					<ActionPanel.Section>
						<Action title="Next Layer" icon={Icon.ArrowRight} shortcut={{ modifiers: ["ctrl"], key: "l" }} onAction={() => setLayer((cur + 1) % n)} />
						<Action
							title="Previous Layer"
							icon={Icon.ArrowLeft}
							shortcut={{ modifiers: ["ctrl"], key: "h" }}
							onAction={() => setLayer((cur + n - 1) % n)}
						/>
					</ActionPanel.Section>
					<ActionPanel.Section title="Layers">
						{names.map((nm, i) => (
							<Action
								key={i}
								title={`Show Layer ${nm}`}
								icon={i === cur ? Icon.CheckCircle : Icon.Circle}
								shortcut={i < 9 ? { modifiers: ["ctrl"], key: String(i + 1) as Kb.Shortcut["key"] } : undefined}
								onAction={() => setLayer(i)}
							/>
						))}
					</ActionPanel.Section>
					<ActionPanel.Section>{reload}</ActionPanel.Section>
				</ActionPanel>
			}
		/>
	);
}
