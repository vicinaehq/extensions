import { useState } from "react";
import { Action, ActionPanel, Icon } from "@vicinae/api";
import { useArdiaQuery } from "../hooks/useArdiaQuery";
import { act, call } from "../lib/ardia";
import type { Device } from "../lib/types";

function deviceIcon(kind: string): Icon {
  if (kind === "phone") return Icon.Mobile;
  return kind === "mac" ? Icon.Monitor : Icon.Devices;
}

/** Submenu listing the devices a tab can be sent to; devices are only fetched once it is opened. */
export function SendToDevice({ tab, profile }: { tab: string; profile: string }) {
  const [opened, setOpened] = useState(false);
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    () => call<Device[]>("sync.devices", { profile }),
    [profile],
    { enabled: opened },
  );

  return (
    <ActionPanel.Submenu title="Send to Device" icon={Icon.Airplane} onOpen={() => setOpened(true)}>
      {isLoading && <Action title="Loading devices…" icon={Icon.Clock} onAction={() => {}} />}
      {(data ?? []).map((d) => (
        <Action
          key={d.id}
          title={d.name}
          icon={deviceIcon(d.kind)}
          onAction={() =>
            void act(`Send to ${d.name}`, () => call("sync.sendTab", { tab, device: d.id }))
          }
        />
      ))}
      {error && !isLoading && (
        <>
          <Action
            title={`Could not list devices: ${error.message}`}
            icon={Icon.Warning}
            onAction={() => {}}
          />
          <Action title="Retry" icon={Icon.ArrowClockwise} onAction={() => void revalidate()} />
        </>
      )}
      {!isLoading && !error && data?.length === 0 && (
        <Action title="No Other Devices in Sync" icon={Icon.Info} onAction={() => {}} />
      )}
      {opened && !isLoading && (
        <Action
          title="Refresh Devices"
          icon={Icon.ArrowClockwise}
          onAction={() => void revalidate()}
        />
      )}
    </ActionPanel.Submenu>
  );
}
