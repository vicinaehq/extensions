import { closeMainWindow, LaunchProps, PopToRootType, showHUD } from "@vicinae/api";
import { api, loadAuth } from "./api";
import { DesktopAction, openApp, openInApp } from "./app";

interface Context {
  action: DesktopAction;
  id: string;
  name: string;
  type: string;
  position: string;
}

export default async function Command({ launchContext }: LaunchProps) {
  // Suspended keeps this command running after the window closes
  await closeMainWindow({ popToRootType: PopToRootType.Suspended });
  await showHUD("Opening in Jellyfin", { popToRootType: PopToRootType.Suspended });
  const auth = await loadAuth();
  const jellyfin = auth && api(auth);
  const context = launchContext as Context | undefined;
  if (!context?.id || !jellyfin) return openApp(jellyfin);
  const item = {
    Id: context.id,
    Name: context.name,
    Type: context.type,
    UserData: { Played: false, IsFavorite: false, PlaybackPositionTicks: Number(context.position) },
  };
  await openInApp(jellyfin, item, context.action);
}
