import {
	Action,
	ActionPanel,
	Form,
	Icon,
	LocalStorage,
	PopToRootType,
	showHUD,
	showToast,
	Toast,
} from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import {
	BROWSERS,
	findInstalledBrowsers,
	type InstalledBrowser,
} from "../lib/browsers";
import {
	FALLBACK_ICON,
	newWebAppId,
	saveIcon,
	type WebApp,
	writeWebApp,
} from "../lib/desktop";
import { syncLinkRouter } from "../lib/links";
import {
	fetchSiteInfo,
	findIcon,
	normalizeUrl,
	type SiteInfo,
} from "../lib/site";

const LAST_BROWSER = "last-browser";
const LAST_PROFILE = "last-profile";

type Props = {
	/** Existing app to edit. Omit to install a new one. */
	app?: WebApp;
	initialUrl?: string;
	/** Called after a successful save. */
	onSaved?: () => void;
};

const tryNormalize = (url: string) => {
	try {
		return normalizeUrl(url);
	} catch {
		return undefined;
	}
};

export function WebAppForm({ app, initialUrl, onSaved }: Props) {
	const [browsers, setBrowsers] = useState<InstalledBrowser[]>();
	const [url, setUrl] = useState(app?.url ?? initialUrl ?? "");
	const [name, setName] = useState(app?.name ?? "");
	const nameTouched = useRef(Boolean(app));
	const [browserId, setBrowserId] = useState<string>();
	const [profile, setProfile] = useState<string>();
	const [handleLinks, setHandleLinks] = useState(app?.handleLinks ?? true);
	const [site, setSite] = useState<{ url: string; info: SiteInfo }>();
	const [fetching, setFetching] = useState(false);
	const [saving, setSaving] = useState(false);
	const [urlError, setUrlError] = useState<string>();
	const [nameError, setNameError] = useState<string>();

	// Detect browsers, and pick the app's browser or the one used last time.
	useEffect(() => {
		(async () => {
			const found = await findInstalledBrowsers();
			const lastBrowser = await LocalStorage.getItem<string>(LAST_BROWSER);
			const lastProfile = await LocalStorage.getItem<string>(LAST_PROFILE);
			const browser =
				found.find((b) => b.id === (app?.browserId ?? lastBrowser)) ?? found[0];
			setBrowsers(found);
			if (browser) {
				setBrowserId(browser.id);
				const wanted = app ? app.profile : lastProfile;
				setProfile(
					browser.profiles.find((p) => p.directory === wanted)?.directory ??
						browser.profiles[0].directory,
				);
			}
		})();
	}, []);

	// Look up the site's name (and icons) shortly after the URL stops changing.
	useEffect(() => {
		const normalized = tryNormalize(url);
		if (
			!normalized ||
			normalized === site?.url ||
			(app && normalized === app.url)
		)
			return;
		let cancelled = false;
		const timer = setTimeout(async () => {
			setFetching(true);
			try {
				const info = await fetchSiteInfo(normalized);
				if (cancelled) return;
				setSite({ url: normalized, info });
				if (!nameTouched.current) setName(info.name);
			} catch {
				// The site may block us or need a login; the user can still type a name.
				if (!cancelled && !nameTouched.current)
					setName(new URL(normalized).hostname);
			} finally {
				if (!cancelled) setFetching(false);
			}
		}, 600);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [url]);

	const browser = browsers?.find((b) => b.id === browserId);

	const submit = async () => {
		const normalized = tryNormalize(url);
		const trimmedName = name.trim();
		setUrlError(normalized ? undefined : "Enter a valid http or https URL");
		setNameError(trimmedName ? undefined : "Enter a name");
		if (!normalized || !trimmedName || !browser || !profile || saving) return;

		setSaving(true);
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: app ? "Saving…" : "Installing…",
		});
		try {
			const id = app?.id ?? (await newWebAppId(trimmedName));
			const sameTarget =
				app &&
				app.url === normalized &&
				app.browserId === browser.id &&
				app.profile === profile;
			let icon = app?.icon ?? FALLBACK_ICON;
			if (!sameTarget || icon === FALLBACK_ICON) {
				toast.title = "Finding an icon…";
				const found = await findIcon({
					url: normalized,
					browser,
					profile,
					iconUrls: site?.url === normalized ? site.info.iconUrls : undefined,
				});
				icon = found
					? await saveIcon(id, found.icon, app?.icon)
					: FALLBACK_ICON;
			}
			await writeWebApp({
				id,
				name: trimmedName,
				url: normalized,
				browser,
				profile,
				icon,
				handleLinks,
			});
			await syncLinkRouter();
			await LocalStorage.setItem(LAST_BROWSER, browser.id);
			await LocalStorage.setItem(LAST_PROFILE, profile);

			const noIcon =
				icon === FALLBACK_ICON
					? " No icon found yet: open it once, then use Refresh Icon."
					: "";
			if (onSaved) {
				toast.style = Toast.Style.Success;
				toast.title = `Saved “${trimmedName}”`;
				toast.message = noIcon.trim() || undefined;
				onSaved();
			} else {
				await toast.hide();
				// Start fresh next time instead of reopening the filled-in form.
				await showHUD(`Installed “${trimmedName}”.${noIcon}`, {
					clearRootSearch: true,
					popToRootType: PopToRootType.Immediate,
				});
			}
		} catch (error) {
			toast.style = Toast.Style.Failure;
			toast.title = app ? "Couldn't save web app" : "Couldn't install web app";
			toast.message = error instanceof Error ? error.message : String(error);
		} finally {
			setSaving(false);
		}
	};

	if (browsers && browsers.length === 0) {
		return (
			<Form>
				<Form.Description
					title="No supported browser"
					text={`Web apps open in a Chromium-based browser's app mode. Install one of: ${BROWSERS.map((b) => b.name).join(", ")}.`}
				/>
			</Form>
		);
	}

	return (
		<Form
			isLoading={!browsers || fetching || saving}
			navigationTitle={app ? `Edit ${app.name}` : "Install Web App"}
			actions={
				<ActionPanel>
					<Action.SubmitForm
						title={app ? "Save Web App" : "Install Web App"}
						icon={Icon.Download}
						onSubmit={submit}
					/>
				</ActionPanel>
			}
		>
			<Form.TextField
				id="url"
				title="URL"
				placeholder="https://example.com"
				autoFocus={!app}
				value={url}
				error={urlError}
				onChange={(value) => {
					setUrl(value);
					if (urlError) setUrlError(undefined);
				}}
			/>
			<Form.TextField
				id="name"
				title="Name"
				placeholder={fetching ? "Looking up the site…" : "App name"}
				value={name}
				error={nameError}
				onChange={(value) => {
					nameTouched.current = true;
					setName(value);
					if (nameError) setNameError(undefined);
				}}
			/>
			<Form.Separator />
			<Form.Dropdown
				id="browser"
				title="Browser"
				value={browserId}
				onChange={(value) => {
					setBrowserId(value);
					const next = browsers?.find((b) => b.id === value);
					if (next && !next.profiles.some((p) => p.directory === profile))
						setProfile(next.profiles[0].directory);
				}}
			>
				{(browsers ?? []).map((b) => (
					<Form.Dropdown.Item key={b.id} title={b.name} value={b.id} />
				))}
			</Form.Dropdown>
			<Form.Dropdown
				id="profile"
				title="Profile"
				value={profile}
				onChange={setProfile}
			>
				{(browser?.profiles ?? []).map((p) => (
					<Form.Dropdown.Item
						key={p.directory}
						title={p.name}
						value={p.directory}
					/>
				))}
			</Form.Dropdown>
			<Form.Description text="Pick the profile you're signed in to the site with. Its saved site icons are used when the site blocks icon downloads." />
			<Form.Separator />
			<Form.Checkbox
				id="handleLinks"
				title="Links"
				label="Open links to this site in the app"
				value={handleLinks}
				onChange={setHandleLinks}
			/>
			<Form.Description text="Applies while link handling is on. Turn it on from Manage Web Apps." />
		</Form>
	);
}
