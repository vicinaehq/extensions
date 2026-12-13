import { Action, Icon } from "@vicinae/api";

interface ConnectDisconnectActionsProps {
  connected: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}

export default function ConnectDisconnectActions({
  connected,
  onConnect,
  onDisconnect,
}: ConnectDisconnectActionsProps) {
  if (connected) {
    return (
      <>
        <Action
          title="Disconnect"
          icon={Icon.WifiDisabled}
          onAction={onDisconnect}
          shortcut={{ modifiers: ["cmd"], key: "d" }}
        />
        <Action title="" onAction={onDisconnect} />
      </>
    );
  }

  return (
    <>
      <Action
        title="Connect"
        icon={Icon.Wifi}
        onAction={onConnect}
        shortcut={{ modifiers: ["cmd"], key: "enter" }}
      />
      <Action title="" onAction={onConnect} />
    </>
  );
}
