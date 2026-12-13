import {
  Action,
  ActionPanel,
  Color,
  Icon,
  List,
  showToast,
  useNavigation,
} from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import {
  executeNmcliCommand,
  executeNmcliCommandSilent,
} from "../utils/execute-nmcli";
import {
  loadSavedNetworks as apiLoadSavedNetworks,
  loadWifiDevice,
  parseWifiList,
  type SavedNetwork,
  type WifiDevice,
} from "../utils/wifi-helpers-nmcli";
import ChangePasswordForm from "../components/ChangePasswordFormNmcli";
import ConnectDisconnectActions from "../components/ConnectDisconnectActions";
import ConnectHiddenForm, {
  ConnectHiddenAction,
} from "../components/ConnectHiddenFormNmcli";
import { getNetworkDisplay } from "../utils/network-display";

interface SavedNetworksResult {
  networks: SavedNetwork[];
  isLoading: boolean;
  error: string | null;
}

export default function ManageSavedNetworksNmcli() {
  const { push } = useNavigation();
  const connectingNames = useRef(new Set<string>());
  const disconnecting = useRef(false);
  const [savedNetworks, setSavedNetworks] = useState<SavedNetworksResult>({
    networks: [],
    isLoading: true,
    error: null,
  });
  const [wifiDevice, setWifiDevice] = useState<WifiDevice | null>(null);
  const [availableNetworks, setAvailableNetworks] = useState<
    Map<string, string>
  >(new Map());

  const loadWifiDeviceData = async () => {
    const device = await loadWifiDevice();
    setWifiDevice(device);
  };

  const loadAvailableNetworks = async () => {
    try {
      const result = await executeNmcliCommandSilent(
        "device wifi list --rescan yes",
        [],
        [
          "-t",
          "-f",
          "IN-USE,BSSID,SSID,MODE,CHAN,RATE,SIGNAL,BARS,SECURITY",
        ],
      );
      if (result.success) {
        const networks = parseWifiList(result.stdout);
        const signalBySsid = new Map<string, string>();

        for (const network of networks) {
          if (!network.ssid) continue;
          const current = signalBySsid.get(network.ssid);
          if (
            current === undefined ||
            network.bars.trim().length > current.trim().length
          ) {
            signalBySsid.set(network.ssid, network.bars);
          }
        }

        setAvailableNetworks(signalBySsid);
      }
    } catch (error) {
      console.error("Failed to load available networks:", error);
    }
  };

  const loadSavedNetworks = async () => {
    try {
      setSavedNetworks((prev) => ({ ...prev, isLoading: true, error: null }));

      const networks = await apiLoadSavedNetworks();
      setSavedNetworks({
        networks,
        isLoading: false,
        error: null,
      });
    } catch (error) {
      setSavedNetworks({
        networks: [],
        isLoading: false,
        error:
          error instanceof Error ? error.message : "Unknown error occurred",
      });
    }
  };

  const handleConnect = async (networkName: string) => {
    if (wifiDevice?.state === "connected" && wifiDevice.connection === networkName) return;
    if (wifiDevice?.connection === networkName && wifiDevice.state === "connecting") return;
    if (
      savedNetworks.networks.some(
        (network) =>
          network.name === networkName &&
          network.state.toLowerCase() === "activating",
      )
    ) return;
    if (connectingNames.current.has(networkName)) return;

    connectingNames.current.add(networkName);
    try {
      await showToast({
        title: "Connecting...",
        message: `Connecting to ${networkName}`,
      });

      const result = await executeNmcliCommand("connection up", [networkName]);

      if (result.success) {
        await showToast({
          title: "Connected",
          message: `Successfully connected to ${networkName}`,
        });
        loadSavedNetworks(); // Refresh the list
        loadWifiDeviceData(); // Refresh device status
      } else {
        await showToast({
          title: "Connection Failed",
          message: result.error || `Could not connect to ${networkName}`,
        });
      }
    } finally {
      connectingNames.current.delete(networkName);
    }
  };

  const handleDisconnect = async () => {
    if (!wifiDevice) {
      await showToast({
        title: "Disconnect Failed",
        message: "No Wi-Fi device found",
      });
      return;
    }
    if (disconnecting.current) return;

    disconnecting.current = true;
    try {
      await showToast({
        title: "Disconnecting...",
        message: "Disconnecting from current network",
      });

      const result = await executeNmcliCommand("device disconnect", [
        wifiDevice.name,
      ]);

      if (result.success) {
        await showToast({
          title: "Disconnected",
          message: "Successfully disconnected from current network",
        });
        loadWifiDeviceData(); // Refresh device status
        loadSavedNetworks(); // Refresh the list
      } else {
        await showToast({
          title: "Disconnect Failed",
          message: result.error || "Could not disconnect from current network",
        });
      }
    } finally {
      disconnecting.current = false;
    }
  };

  const handleForget = async (networkName: string, uuid: string) => {
    await showToast({
      title: "Forgetting Network",
      message: `Removing ${networkName} from saved networks`,
    });

    const result = await executeNmcliCommand("connection delete", [uuid]);

    if (result.success) {
      await showToast({
        title: "Network Forgotten",
        message: `${networkName} has been removed from saved networks`,
      });
      loadSavedNetworks(); // Refresh the list
    } else {
      await showToast({
        title: "Failed to Forget Network",
        message: result.error || `Could not remove ${networkName}`,
      });
    }
  };

  const handleConnectHidden = () => {
    push(
      <ConnectHiddenForm
        onDone={async () => {
          await loadSavedNetworks();
          await loadWifiDeviceData();
        }}
      />,
    );
  };

  const isNetworkConnected = (network: SavedNetwork) =>
    wifiDevice?.state === "connected" && wifiDevice?.connection === network.name;

  const getNetworkState = (network: SavedNetwork) =>
    getNetworkDisplay({
      connected: isNetworkConnected(network),
      connectedStyle: "signal",
      activating: network.state.toLowerCase() === "activating",
      available: availableNetworks.has(network.name),
      bars: availableNetworks.get(network.name),
    });

  useEffect(() => {
    loadWifiDeviceData();
    loadAvailableNetworks();
    loadSavedNetworks();
  }, []);

  if (savedNetworks.error) {
    return (
      <List searchBarPlaceholder="Search saved networks...">
        <List.EmptyView
          title="Failed to Load Networks"
          description={savedNetworks.error}
          icon={Icon.Exclamationmark}
          actions={
            <ActionPanel>
              <Action
                title="Retry"
                icon={Icon.ArrowClockwise}
                onAction={loadSavedNetworks}
              />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  if (savedNetworks.networks.length === 0 && !savedNetworks.isLoading) {
    return (
      <List searchBarPlaceholder="Search saved networks...">
        <List.EmptyView
          title="No Saved Networks"
          description="No saved Wi-Fi networks found. Connect to a network first to save it."
          icon={Icon.Wifi}
          actions={
            <ActionPanel>
              <ConnectHiddenAction onAction={handleConnectHidden} />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  return (
    <List
      searchBarPlaceholder="Search saved networks..."
      isShowingDetail={true}
      isLoading={savedNetworks.isLoading}
    >
      <List.Section title={`Saved Networks (${savedNetworks.networks.length})`}>
        {savedNetworks.networks.map((network) => (
          <List.Item
            key={network.uuid}
            title={network.name}
            icon={getNetworkState(network)}
            detail={
              <List.Item.Detail
                markdown={`# ${network.name}`}
                metadata={
                  <List.Item.Detail.Metadata>
                    <List.Item.Detail.Metadata.Label
                      title="Type"
                      text={network.type}
                    />
                    <List.Item.Detail.Metadata.Label
                      title="Device"
                      text={network.device || "No device"}
                    />
                    <List.Item.Detail.Metadata.Label
                      title="State"
                      text={network.state}
                    />
                    <List.Item.Detail.Metadata.Separator />
                    <List.Item.Detail.Metadata.Label
                      title="UUID"
                      text={network.uuid}
                    />
                  </List.Item.Detail.Metadata>
                }
              />
            }
            actions={
              <ActionPanel>
                <ConnectDisconnectActions
                  connected={isNetworkConnected(network)}
                  onConnect={() => handleConnect(network.name)}
                  onDisconnect={handleDisconnect}
                />
                <ConnectHiddenAction onAction={handleConnectHidden} />
                <Action
                  title="Change Password"
                  icon={Icon.Key}
                  onAction={() =>
                    push(
                      <ChangePasswordForm
                        network={network}
                        onDone={() => {
                          loadSavedNetworks();
                          loadWifiDeviceData();
                        }}
                      />,
                    )
                  }
                  shortcut={{ modifiers: ["cmd"], key: "p" }}
                />
                <Action
                  title="Forget Network"
                  icon={Icon.Trash}
                  onAction={() => handleForget(network.name, network.uuid)}
                  shortcut={{ modifiers: ["cmd"], key: "delete" }}
                />
                <Action.CopyToClipboard
                  title="Copy Network Name"
                  content={network.name}
                  shortcut={{ modifiers: ["cmd"], key: "c" }}
                />
                <Action.CopyToClipboard
                  title="Copy UUID"
                  content={network.uuid}
                  shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
                />
                <Action
                  title="Refresh"
                  icon={Icon.ArrowClockwise}
                  onAction={() => {
                    loadWifiDeviceData();
                    loadAvailableNetworks();
                    loadSavedNetworks();
                  }}
                  shortcut={{ modifiers: ["cmd"], key: "r" }}
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}
