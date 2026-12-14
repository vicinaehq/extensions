import { Color, Icon } from "@vicinae/api";

export interface NetworkDisplayState {
  connected?: boolean;
  connectedStyle?: "check" | "signal";
  activating?: boolean;
  available?: boolean;
  bars?: string;
}

export interface NetworkDisplay {
  source: Icon;
  tintColor: Color;
}

/**
 * Single source of truth for how a network is rendered in list views.
 */
export function getNetworkDisplay({
  connected = false,
  connectedStyle = "check",
  activating = false,
  available = true,
  bars,
}: NetworkDisplayState): NetworkDisplay {
  if (connected) {
    if (connectedStyle === "signal") {
      return {
        source: bars !== undefined ? getSignalIcon(bars) : Icon.Wifi,
        tintColor: Color.Green,
      };
    }
    return { source: Icon.CheckCircle, tintColor: Color.Green };
  }
  if (activating) {
    return { source: Icon.Clock, tintColor: Color.Orange };
  }
  if (available && bars !== undefined) {
    return { source: getSignalIcon(bars), tintColor: Color.PrimaryText };
  }
  return { source: Icon.WifiDisabled, tintColor: Color.SecondaryText };
}

function getSignalIcon(bars: string): Icon {
  const level = bars.trim();
  if (level === "****") return Icon.FullSignal;
  if (level === "***") return Icon.Signal3;
  if (level === "**") return Icon.Signal2;
  if (level === "*") return Icon.Signal1;
  return Icon.Signal0;
}
