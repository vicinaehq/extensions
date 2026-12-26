import {
	Action,
	ActionPanel,
	Color,
	Icon,
	List,
	showToast,
	Toast,
	useNavigation,
} from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import type { TorrentFile } from "./lib/aria2";
import type { Config } from "./lib/config";
import { connect } from "./lib/daemon";
import { acquireMutation } from "./lib/mutation";
import { formatBytes } from "./lib/format";
import { errorMessage } from "./lib/system";

export function SelectFiles({
	config,
	gid,
	name,
	active,
	onApplied,
}: {
	config: Config;
	gid: string;
	name: string;
	active: boolean;
	onApplied: () => void;
}) {
	const [files, setFiles] = useState<TorrentFile[]>();
	const { pop } = useNavigation();
	const busy = useRef(false);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		connect(config)
			.then((aria2) => aria2.files(gid))
			.then(setFiles)
			.catch((error) => {
				setFiles([]);
				showToast({
					style: Toast.Style.Failure,
					title: "Could not load files",
					message: errorMessage(error),
				});
			});
	}, [config, gid]);

	const selected = files?.filter((f) => f.selected) ?? [];
	const size = formatBytes(selected.reduce((sum, f) => sum + f.size, 0));

	const setAll = (value: boolean) =>
		setFiles((current) => current?.map((f) => ({ ...f, selected: value })));

	const toggle = (index: string) =>
		setFiles((current) =>
			current?.map((f) =>
				f.index === index ? { ...f, selected: !f.selected } : f,
			),
		);

	const start = async () => {
		if (busy.current) return;
		busy.current = true;
		setSaving(true);
		try {
			// An empty selection would mean "everything" to aria2.
			if (selected.length === 0) throw new Error("Select at least one file");
			const unlock = acquireMutation(config.stateDir, "downloads");
			try {
				const aria2 = await connect(config);
				await aria2.applySelection(
					gid,
					selected.map((f) => f.index),
				);
			} finally {
				unlock();
			}
			pop();
			onApplied();
		} catch (error) {
			showToast({
				style: Toast.Style.Failure,
				title: "Could not apply file selection",
				message: errorMessage(error),
			});
		} finally {
			busy.current = false;
			setSaving(false);
		}
	};

	const bulkActions = (
		<ActionPanel.Section>
			<Action
				title="Select All"
				icon={Icon.CheckCircle}
				shortcut={{ modifiers: ["cmd"], key: "a" }}
				onAction={() => !busy.current && setAll(true)}
			/>
			<Action
				title="Deselect All"
				icon={Icon.Circle}
				shortcut={{ modifiers: ["cmd", "shift"], key: "a" }}
				onAction={() => !busy.current && setAll(false)}
			/>
		</ActionPanel.Section>
	);

	const startAction = (
		<Action
			title={
				saving ? "Applying…" : active ? "Apply Selection" : "Start Download"
			}
			icon={Icon.Download}
			shortcut={{ modifiers: ["cmd"], key: "return" }}
			onAction={start}
		/>
	);

	return (
		<List
			isLoading={files === undefined || saving}
			navigationTitle={name}
			searchBarPlaceholder="Search files"
		>
			{selected.length > 0 && (
				<List.Item
					id="start"
					title={active ? "Apply Selection" : "Start Download"}
					subtitle={`${selected.length} of ${files?.length} files · ${size}`}
					icon={Icon.Download}
					actions={
						<ActionPanel>
							{startAction}
							{bulkActions}
						</ActionPanel>
					}
				/>
			)}
			<List.Section title="Files">
				{files?.map((f) => (
					<List.Item
						key={f.index}
						id={f.index}
						title={f.name}
						icon={
							f.selected
								? { source: Icon.CheckCircle, tintColor: Color.Green }
								: { source: Icon.Circle, tintColor: Color.SecondaryText }
						}
						accessories={[{ text: formatBytes(f.size) }]}
						actions={
							<ActionPanel>
								<Action
									title={f.selected ? "Skip File" : "Include File"}
									icon={f.selected ? Icon.Circle : Icon.CheckCircle}
									onAction={() => !busy.current && toggle(f.index)}
								/>
								{startAction}
								{bulkActions}
							</ActionPanel>
						}
					/>
				))}
			</List.Section>
		</List>
	);
}
