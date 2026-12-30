import { Action, ActionPanel, Icon, List, PopToRootType, closeMainWindow, showHUD } from "@vicinae/api";
import { useEffect, useState } from "react";
import { type ChromeProfile, listProfiles, openProfile } from "./profiles";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function open(profile: ChromeProfile) {
  await closeMainWindow({ clearRootSearch: true, popToRootType: PopToRootType.Immediate });
  try {
    await openProfile(profile);
  } catch (error) {
    await showHUD(`Could not open ${profile.browser.name} profile ${profile.name}: ${errorMessage(error)}`);
  }
}

export default function OpenProfile() {
  const [profiles, setProfiles] = useState<ChromeProfile[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    listProfiles().then(setProfiles, (reason) => setError(errorMessage(reason)));
  }, []);

  return (
    <List isLoading={!profiles && !error} searchBarPlaceholder="Search Chrome profiles">
      <List.EmptyView
        icon={error ? Icon.Warning : Icon.Person}
        title={error ? "Could not read Chrome profiles" : "No Chrome profiles found"}
        description={error ?? "Install Google Chrome or Chromium and start it once."}
      />
      {profiles?.map((profile) => (
        <List.Item
          key={`${profile.browser.name}/${profile.directory}`}
          id={`${profile.browser.name}/${profile.directory}`}
          title={profile.name}
          subtitle={profile.accountName}
          keywords={[profile.accountName]}
          icon={Icon.Person}
          accessories={[{ text: profile.browser.name }]}
          actions={
            <ActionPanel>
              <Action title="Open Profile" icon={Icon.Globe01} onAction={() => open(profile)} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
