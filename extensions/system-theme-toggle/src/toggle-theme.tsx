import { showToast, Toast } from "@vicinae/api";
import { toggleSystemTheme, UserFacingError } from "./theme";

export default async function ToggleThemeCommand() {
  try {
    const { nowDark } = toggleSystemTheme();

    await showToast({
      style: Toast.Style.Success,
      title: `${nowDark ? "Dark" : "Light"} Mode Activated`,
    });
  } catch (error) {
    console.error("Failed to toggle the system theme:", error);
    if (error instanceof UserFacingError) {
      await showToast({ style: Toast.Style.Failure, title: error.title, message: error.message });
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: "Failed to toggle the system theme",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}