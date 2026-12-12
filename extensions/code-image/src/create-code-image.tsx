import { pathToFileURL } from "node:url";
import {
	Action,
	ActionPanel,
	Clipboard,
	Form,
	Icon,
	getSelectedText,
	openExtensionPreferences,
	showToast,
	Toast,
	useNavigation,
} from "@vicinae/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readEditorInput } from "./lib/editor-input";
import type { PreparedImage, RenderRequest } from "./lib/engine";
import { AUTO_LANGUAGE, LANGUAGES, languageTitle } from "./lib/languages";
import { decideExportScale, fmt } from "./lib/limits";
import {
	type Appearance,
	DEFAULT_APPEARANCE,
	type FrameStyle,
	PADDING_OPTIONS,
	parseCustomWidth,
	WIDTH_PRESETS,
	type WidthMode,
} from "./lib/settings";
import { THEME_FAMILIES } from "./lib/themes";
import { FullPreview } from "./vicinae/full-preview";
import { copyPng, describeSize, rasterizeForExport, saveToDisk, tildify, yieldToUi } from "./vicinae/exports";
import {
	errorMessage,
	getEngine,
	loadAppearance,
	preferences,
	saveAppearance,
	styleOptions,
	tabSize,
} from "./vicinae/runtime";
import { PREVIEW_BOXES, type PreviewState, usePreview } from "./vicinae/use-preview";

const WIDTH_LABELS: Record<string, string> = {
	"800": "800 px",
	"1200": "1200 px",
	"1920": "1920 px · Full HD",
	"2560": "2560 px · QHD",
	"3840": "3840 px · 4K",
};

/**
 * In the Vicinae SDK only the `style` and `title` setters publish a toast update;
 * `message` is just stored. Assign it first so the update carries it.
 */
function setToast(toast: Toast, style: Toast.Style, title: string, message?: string): void {
	toast.message = message;
	toast.style = style;
	toast.title = title;
}

function escapeMarkup(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function previewMarkup(state: PreviewState, requestedScale: number): string {
	if (state.empty) return "Paste or type some code to see a live preview.";
	const lines: string[] = [];
	if (state.file && state.displayWidth && state.displayHeight && state.image) {
		const url = pathToFileURL(state.file).href;
		lines.push(`<img src="${url}" width="${state.displayWidth}" height="${state.displayHeight}">`);
		const { width, height } = state.image;
		let size = `${fmt(width)} × ${fmt(height)} px`;
		try {
			const { scale } = decideExportScale(width, height, requestedScale);
			size += ` · exports at ${scale}× → ${fmt(width * scale)} × ${fmt(height * scale)} px`;
			if (scale !== requestedScale) size += ` (limited from ${requestedScale}×)`;
		} catch (error) {
			size += ` · ${errorMessage(error)}`;
		}
		lines.push(escapeMarkup(size));
		for (const note of state.image.notes) lines.push(`<font color="#d97706">⚠ ${escapeMarkup(note)}</font>`);
	} else if (!state.error) {
		lines.push("Rendering preview…");
	}
	if (state.error) lines.push(`<font color="#dc2626">⚠ ${escapeMarkup(state.error)}</font>`);
	return lines.join("<br>");
}

export default function CreateCodeImage() {
	return <CodeImageEditor />;
}

export function CodeImageEditor({ fromSelection = false }: { fromSelection?: boolean }) {
	const prefs = useMemo(() => preferences(), []);
	const source = fromSelection ? "selection" : prefs.prefillFromClipboard ? "clipboard" : "empty";
	// Preferences are fixed for the lifetime of a command; changes apply on the next launch.
	const style = useMemo(() => styleOptions(), []);
	const box = PREVIEW_BOXES[prefs.previewSize] ?? PREVIEW_BOXES.standard;
	const { push } = useNavigation();

	const [appearance, setAppearanceState] = useState<Appearance | undefined>();
	const [code, setCode] = useState("");
	const [title, setTitle] = useState("");
	const [language, setLanguage] = useState(AUTO_LANGUAGE);
	const [customWidthText, setCustomWidthText] = useState("");
	const [busy, setBusy] = useState(false);
	const [lastSaved, setLastSaved] = useState<string | undefined>();

	// Set once the user changes appearance; a late load must not overwrite that.
	const appearanceDirty = useRef(false);

	// Initial load: load the appearance and input together before showing the editable form.
	useEffect(() => {
		let cancelled = false;
		(async () => {
			const [saved, input] = await Promise.all([
				loadAppearance(),
				readEditorInput(source, getSelectedText, () => Clipboard.readText()),
			]);
			if (cancelled) return;
			if (!appearanceDirty.current) {
				setAppearanceState(saved);
				setCustomWidthText(String(saved.customWidth));
			}
			setCode(input.code);
			if (input.notice) {
				await showToast({ style: Toast.Style.Failure, title: "No code loaded", message: input.notice });
			}
		})();
		// Warm up fonts/WASM while the form appears.
		getEngine().catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [source]);

	const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const pendingSave = useRef<Appearance | undefined>(undefined);
	const flushSave = useCallback(() => {
		clearTimeout(saveTimer.current);
		saveTimer.current = undefined;
		const next = pendingSave.current;
		pendingSave.current = undefined;
		if (next) saveAppearance(next).catch((e) => console.error("Failed to save appearance", e));
	}, []);
	const update = useCallback(
		(patch: Partial<Appearance>) => {
			appearanceDirty.current = true;
			setAppearanceState((prev) => {
				const next = { ...(prev ?? DEFAULT_APPEARANCE), ...patch };
				pendingSave.current = next;
				clearTimeout(saveTimer.current);
				saveTimer.current = setTimeout(flushSave, 300);
				return next;
			});
		},
		[flushSave],
	);
	// Don't lose the last change when the editor closes within the debounce window.
	useEffect(() => flushSave, [flushSave]);

	const request = useMemo<RenderRequest | undefined>(
		() => (appearance ? { code, title, language, appearance, style, tabSize: tabSize() } : undefined),
		[code, title, language, appearance, style],
	);
	const preview = usePreview(request, box);
	const latestRequest = useRef(request);
	latestRequest.current = request;
	const customWidthError =
		appearance?.widthMode === "custom" ? parseCustomWidth(customWidthText).error : undefined;
	const latestWidthError = useRef(customWidthError);
	latestWidthError.current = customWidthError;

	/** Exports always use the latest form state, never a stale debounced preview. */
	const prepareLatest = useCallback(async (): Promise<PreparedImage> => {
		const req = latestRequest.current;
		if (!req || !req.code.trim()) throw new Error("There is no code to render yet.");
		if (latestWidthError.current) throw new Error(`Fix the custom width first: ${latestWidthError.current}`);
		const engine = await getEngine();
		return engine.prepare(req);
	}, []);

	// A ref, not the `busy` state: two quick key presses run before React re-renders.
	const busyRef = useRef(false);
	const runExport = useCallback(
		async (label: string, task: (toast: Toast) => Promise<void>) => {
			if (busyRef.current) return;
			busyRef.current = true;
			setBusy(true);
			const toast = await showToast({ style: Toast.Style.Animated, title: label });
			try {
				await yieldToUi();
				await task(toast);
			} catch (error) {
				setToast(toast, Toast.Style.Failure, "Export failed", errorMessage(error));
			} finally {
				busyRef.current = false;
				setBusy(false);
			}
		},
		[],
	);

	const onCopy = () =>
		runExport("Rendering PNG…", async (toast) => {
			const engine = await getEngine();
			const image = await prepareLatest();
			const out = rasterizeForExport(engine, image, style.scale);
			const result = await copyPng(out.png);
			if (result.kind === "image") setToast(toast, Toast.Style.Success, "Copied PNG to clipboard", describeSize(out));
			else setToast(toast, Toast.Style.Success, "Copied PNG as a file", result.detail);
		});

	const onSavePng = () =>
		runExport("Saving PNG…", async (toast) => {
			const engine = await getEngine();
			const image = await prepareLatest();
			const out = rasterizeForExport(engine, image, style.scale);
			const file = await saveToDisk(out.png, "png", title, image.language, prefs.saveDirectory);
			setLastSaved(file);
			setToast(toast, Toast.Style.Success, `Saved ${tildify(file)}`, describeSize(out));
		});

	const onSaveSvg = () =>
		runExport("Saving SVG…", async (toast) => {
			const engine = await getEngine();
			const image = await prepareLatest();
			const svg = engine.exportSvg(image);
			const file = await saveToDisk(svg, "svg", title, image.language, prefs.saveDirectory);
			setLastSaved(file);
			setToast(
				toast,
				Toast.Style.Success,
				`Saved ${tildify(file)}`,
				`${fmt(image.width)} × ${fmt(image.height)} px, text as outlines`,
			);
		});

	const onReset = async () => {
		update(DEFAULT_APPEARANCE);
		setCustomWidthText(String(DEFAULT_APPEARANCE.customWidth));
		await showToast({ style: Toast.Style.Success, title: "Appearance reset to defaults" });
	};

	const onFullPreview = async () => {
		try {
			const image = await prepareLatest();
			push(<FullPreview image={image} title={title} />);
		} catch (error) {
			await showToast({ style: Toast.Style.Failure, title: "Nothing to preview", message: errorMessage(error) });
		}
	};

	const a = appearance ?? DEFAULT_APPEARANCE;
	const detected = preview.image?.language;

	const actions = (
		<ActionPanel>
			<ActionPanel.Section title="Export">
				<Action
					title="Copy PNG to Clipboard"
					icon={Icon.CopyClipboard}
					shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
					onAction={onCopy}
				/>
				<Action title="Save PNG" icon={Icon.Download} shortcut={{ modifiers: ["cmd"], key: "s" }} onAction={onSavePng} />
				<Action
					title="Save SVG"
					icon={Icon.SaveDocument}
					shortcut={{ modifiers: ["cmd", "shift"], key: "s" }}
					onAction={onSaveSvg}
				/>
			</ActionPanel.Section>
			<ActionPanel.Section>
				<Action
					title="Show Full-Size Preview"
					icon={Icon.Eye}
					shortcut={{ modifiers: ["cmd"], key: "y" }}
					onAction={onFullPreview}
				/>
				{lastSaved ? (
					<Action.ShowInFinder title="Show Saved File" path={lastSaved} shortcut={{ modifiers: ["cmd"], key: "o" }} />
				) : null}
				<Action
					title="Open Extension Settings"
					icon={Icon.Cog}
					shortcut={{ modifiers: ["cmd"], key: "," }}
					onAction={openExtensionPreferences}
				/>
				<Action
					title="Reset Appearance to Defaults"
					icon={Icon.ArrowCounterClockwise}
					style="destructive"
					shortcut={{ modifiers: ["cmd", "shift"], key: "r" }}
					onAction={onReset}
				/>
			</ActionPanel.Section>
		</ActionPanel>
	);

	if (!appearance) return <Form isLoading navigationTitle="Code Image" actions={actions} />;

	return (
		<Form isLoading={preview.rendering || busy} navigationTitle="Code Image" actions={actions}>
			<Form.Description
				title="Preview"
				text={
					customWidthError
						? `${previewMarkup(preview, style.scale)}<br><font color="#dc2626">⚠ Custom width is invalid; the preview shows the last valid width and exports are blocked.</font>`
						: previewMarkup(preview, style.scale)
				}
			/>
			<Form.TextArea id="code" title="Code" placeholder="Paste or type code…" value={code} onChange={setCode} autoFocus />
			<Form.TextField id="title" title="Title" placeholder="Optional, e.g. main.rs" value={title} onChange={setTitle} />
			<Form.Dropdown id="language" title="Language" value={language} onChange={setLanguage}>
				<Form.Dropdown.Item
					value={AUTO_LANGUAGE}
					title={detected ? `Auto-detect · ${languageTitle(detected)}` : "Auto-detect"}
					icon={Icon.Wand}
				/>
				<Form.Dropdown.Section title="Languages">
					{LANGUAGES.map((l) => (
						<Form.Dropdown.Item key={l.id} value={l.id} title={l.title} />
					))}
				</Form.Dropdown.Section>
			</Form.Dropdown>

			<Form.Separator />

			<Form.Dropdown id="theme" title="Theme" value={a.theme} onChange={(theme) => update({ theme })}>
				{THEME_FAMILIES.map((t) => (
					<Form.Dropdown.Item key={t.id} value={t.id} title={t.title} icon={{ source: Icon.CircleFilled, tintColor: t.swatch }} />
				))}
			</Form.Dropdown>
			<Form.Checkbox id="darkMode" title="" label="Dark mode" value={a.darkMode} onChange={(darkMode) => update({ darkMode })} />
			<Form.Checkbox
				id="lineNumbers"
				title=""
				label="Line numbers"
				value={a.lineNumbers}
				onChange={(lineNumbers) => update({ lineNumbers })}
			/>
			<Form.Dropdown id="frame" title="Frame" value={a.frame} onChange={(v) => update({ frame: v as FrameStyle })}>
				<Form.Dropdown.Item value="gradient" title="Gradient background" icon={Icon.Image} />
				<Form.Dropdown.Item value="transparent" title="Transparent background" icon={Icon.Circle} />
				<Form.Dropdown.Item value="block" title="Code block only" icon={Icon.CodeBlock} />
			</Form.Dropdown>
			{a.frame !== "block" ? (
				<Form.Dropdown id="padding" title="Padding" value={String(a.padding)} onChange={(v) => update({ padding: Number(v) })}>
					{PADDING_OPTIONS.map((p) => (
						<Form.Dropdown.Item key={p} value={String(p)} title={p === 0 ? "None" : `${p} px`} />
					))}
				</Form.Dropdown>
			) : null}

			<Form.Separator />

			<Form.Dropdown
				id="widthMode"
				title="Width"
				value={a.widthMode}
				onChange={(v) => update({ widthMode: v as WidthMode })}
				info={preview.image?.widened ? "Widened so no line is cut — see preview" : undefined}
			>
				<Form.Dropdown.Item value="auto" title="Auto-fit to longest line" />
				{WIDTH_PRESETS.map((w) => (
					<Form.Dropdown.Item key={w} value={String(w)} title={WIDTH_LABELS[String(w)] ?? `${w} px`} />
				))}
				<Form.Dropdown.Item value="custom" title="Custom…" />
			</Form.Dropdown>
			{a.widthMode === "custom" ? (
				<Form.TextField
					id="customWidth"
					title="Custom Width"
					placeholder="e.g. 1440"
					value={customWidthText}
					error={customWidthError}
					info="Image width in px (200–16,384), before export scale"
					onChange={(text) => {
						setCustomWidthText(text);
						const parsed = parseCustomWidth(text);
						if (parsed.value !== undefined) update({ customWidth: parsed.value });
					}}
				/>
			) : null}
			{a.widthMode !== "auto" ? (
				<Form.Checkbox id="wrap" title="" label="Wrap long lines" value={a.wrap} onChange={(wrap) => update({ wrap })} />
			) : null}
		</Form>
	);
}
