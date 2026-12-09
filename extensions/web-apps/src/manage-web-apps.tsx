import {
	Action,
	ActionPanel,
	Alert,
	confirmAlert,
	Icon,
	List,
	showInFileBrowser,
	showToast,
	Toast,
	useNavigation,
} from "@vicinae/api";
import { useEffect, useState } from "react";
import { WebAppForm } from "./components/web-app-form";
import { findInstalledBrowsers, type InstalledBrowser } from "./lib/browsers";
import {
	FALLBACK_ICON,
	listWebApps,
	removeWebApp,
	saveIcon,
	setWebAppHandleLinks,
	setWebAppIcon,
	type WebApp,
} from "./lib/desktop";
import {
	isLinkHandlingOn,
	syncLinkRouter,
	turnOffLinkHandling,
	turnOnLinkHandling,
} from "./lib/links";
import { findIcon } from "./lib/site";

type State = {
	apps: WebApp[];
	browsers: InstalledBrowser[];
	linkHandling: boolean;
};

/** Fetch a new icon for an app. Returns true if one was found. */
const refreshIcon = async (app: WebApp, browsers: InstalledBrowser[]) => {
	const browser = browsers.find((b) => b.id === app.browserId);
	if (!browser) throw new Error("Its browser isn't installed");
	const found = await findIcon({ url: app.url, browser, profile: app.profile });
	if (!found) return false;
	await setWebAppIcon(app, await saveIcon(app.id, found.icon, app.icon));
	return true;
};

const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

export default function ManageWebApps() {
	const [state, setState] = useState<State>();
	const { push, pop } = useNavigation();

	const [loadError, setLoadError] = useState<string>();

	const load = async () => {
		try {
			const browsers = await findInstalledBrowsers();
			const linkHandling = await isLinkHandlingOn().catch(() => false);
			setState({ apps: await listWebApps(browsers), browsers, linkHandling });
			setLoadError(undefined);
		} catch (error) {
			setLoadError(errorMessage(error));
			setState({ apps: [], browsers: [], linkHandling: false });
		}
	};

	useEffect(() => {
		load();
	}, []);

	const refreshOne = async (app: WebApp) => {
		if (!state) return;
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: `Finding an icon for “${app.name}”…`,
		});
		try {
			if (await refreshIcon(app, state.browsers)) {
				toast.style = Toast.Style.Success;
				toast.title = `Updated the icon for “${app.name}”`;
			} else {
				toast.style = Toast.Style.Failure;
				toast.title = "No icon found";
				toast.message =
					"Open the app once so the browser saves its icon, then try again.";
			}
			await load();
		} catch (error) {
			toast.style = Toast.Style.Failure;
			toast.title = "Couldn't refresh the icon";
			toast.message = errorMessage(error);
		}
	};

	const refreshMissing = async () => {
		if (!state) return;
		const missing = state.apps.filter((a) => a.icon === FALLBACK_ICON);
		if (!missing.length) {
			await showToast({
				style: Toast.Style.Success,
				title: "Every web app already has an icon",
			});
			return;
		}
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: `Finding icons for ${missing.length} apps…`,
		});
		let fixed = 0;
		for (const app of missing) {
			try {
				if (await refreshIcon(app, state.browsers)) fixed++;
			} catch {
				// Counted as still missing below.
			}
		}
		toast.style =
			fixed === missing.length ? Toast.Style.Success : Toast.Style.Failure;
		toast.title = `Found icons for ${fixed} of ${missing.length} apps`;
		if (fixed < missing.length)
			toast.message = "Open the remaining apps once, then try again.";
		await load();
	};

	const toggleLinks = async (app: WebApp) => {
		try {
			await setWebAppHandleLinks(app, !app.handleLinks);
			await syncLinkRouter();
			await showToast({
				style: Toast.Style.Success,
				title: app.handleLinks
					? `Links to “${app.name}” open in the browser`
					: `Links to “${app.name}” open in the app`,
				message: state?.linkHandling
					? undefined
					: "Turn on link handling for this to take effect.",
			});
			await load();
		} catch (error) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Couldn't change link handling",
				message: errorMessage(error),
			});
		}
	};

	const setLinkHandling = async (on: boolean) => {
		try {
			const browser = on
				? await turnOnLinkHandling()
				: await turnOffLinkHandling();
			await showToast({
				style: Toast.Style.Success,
				title: on ? "Link handling is on" : "Link handling is off",
				message: on
					? `Links to web apps' sites open in the apps; others in ${browser}.`
					: browser
						? `Links open in ${browser} again.`
						: undefined,
			});
			await load();
		} catch (error) {
			await showToast({
				style: Toast.Style.Failure,
				title: on
					? "Couldn't turn on link handling"
					: "Couldn't turn off link handling",
				message: errorMessage(error),
			});
		}
	};

	const remove = async (app: WebApp) => {
		const confirmed = await confirmAlert({
			title: `Remove “${app.name}”?`,
			message:
				"This deletes its launcher and icon. Your browser data for the site is kept.",
			primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
		});
		if (!confirmed) return;
		try {
			await removeWebApp(app);
			await syncLinkRouter();
			await showToast({
				style: Toast.Style.Success,
				title: `Removed “${app.name}”`,
			});
			await load();
		} catch (error) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Couldn't remove web app",
				message: errorMessage(error),
			});
		}
	};

	const install = (
		<Action.Push
			title="Install Web App"
			icon={Icon.Plus}
			shortcut={{ modifiers: ["ctrl"], key: "n" }}
			target={
				<WebAppForm
					onSaved={() => {
						pop();
						load();
					}}
				/>
			}
		/>
	);

	return (
		<List isLoading={!state} searchBarPlaceholder="Search web apps…">
			{loadError && (
				<List.EmptyView
					icon={Icon.Warning}
					title="Couldn't load web apps"
					description={loadError}
					actions={
						<ActionPanel>
							<Action
								title="Try Again"
								icon={Icon.ArrowClockwise}
								onAction={load}
							/>
						</ActionPanel>
					}
				/>
			)}
			{!loadError && state && state.apps.length === 0 && (
				<List.EmptyView
					icon={Icon.Globe}
					title="No web apps yet"
					description="Install a website as an app to see it here."
					actions={<ActionPanel>{install}</ActionPanel>}
				/>
			)}
			{state?.apps.map((app) => {
				const browser = state.browsers.find((b) => b.id === app.browserId);
				const profile =
					browser?.profiles.find((p) => p.directory === app.profile)?.name ??
					app.profile;
				return (
					<List.Item
						key={app.id}
						title={app.name}
						subtitle={app.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
						keywords={[app.url]}
						icon={app.icon === FALLBACK_ICON ? Icon.Globe : app.icon}
						accessories={[
							...(app.icon === FALLBACK_ICON
								? [{ icon: Icon.Warning, tooltip: "No icon yet" }]
								: []),
							...(app.handleLinks && state.linkHandling
								? [{ icon: Icon.Link, tooltip: "Opens links to its site" }]
								: []),
							{
								text: browser
									? `${browser.name} · ${profile}`
									: "Browser not found",
							},
						]}
						actions={
							<ActionPanel>
								<ActionPanel.Section>
									<Action.Push
										title="Edit Web App"
										icon={Icon.Pencil}
										target={
											<WebAppForm
												app={app}
												onSaved={() => {
													pop();
													load();
												}}
											/>
										}
									/>
									<Action
										title="Refresh Icon"
										icon={Icon.ArrowClockwise}
										shortcut={{ modifiers: ["ctrl"], key: "r" }}
										onAction={() => refreshOne(app)}
									/>
									<Action
										title={
											app.handleLinks
												? "Stop Opening Links in App"
												: "Open Links in App"
										}
										icon={Icon.Link}
										shortcut={{ modifiers: ["ctrl"], key: "l" }}
										onAction={() => toggleLinks(app)}
									/>
									<Action.CopyToClipboard title="Copy URL" content={app.url} />
									<Action
										title="Show Launcher File"
										icon={Icon.Finder}
										onAction={() => showInFileBrowser(app.file)}
									/>
								</ActionPanel.Section>
								<ActionPanel.Section>
									{install}
									<Action
										title="Refresh Missing Icons"
										icon={Icon.ArrowClockwise}
										onAction={refreshMissing}
									/>
									<Action
										title={
											state.linkHandling
												? "Turn Off Link Handling"
												: "Turn On Link Handling"
										}
										icon={Icon.Link}
										onAction={() => setLinkHandling(!state.linkHandling)}
									/>
								</ActionPanel.Section>
								<ActionPanel.Section>
									<Action
										title="Remove Web App"
										icon={Icon.Trash}
										style="destructive"
										shortcut={{ modifiers: ["ctrl"], key: "x" }}
										onAction={() => remove(app)}
									/>
								</ActionPanel.Section>
							</ActionPanel>
						}
					/>
				);
			})}
		</List>
	);
}
