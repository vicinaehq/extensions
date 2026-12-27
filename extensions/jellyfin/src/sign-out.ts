import { LocalStorage, showHUD } from "@vicinae/api";
import { loadAuth, message, request } from "./api";

export default async function Command() {
  try {
    const auth = await loadAuth();
    // revoke the token on the server too
    if (auth) await request(auth.server, "/Sessions/Logout", { token: auth.token, method: "POST" });
  } catch (error) {
    console.error(message(error));
  }
  await LocalStorage.removeItem("auth");
  await showHUD("Signed out of Jellyfin");
}
