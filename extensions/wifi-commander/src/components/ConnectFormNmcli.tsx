import { showToast } from "@vicinae/api";
import { executeNmcliCommand } from "../utils/execute-nmcli";
import PasswordFieldForm from "./PasswordFieldForm";

interface ConnectFormProps {
  ssid: string;
}

export default function ConnectForm({ ssid }: ConnectFormProps) {
  const handleConnect = async (password: string) => {
    await showToast({
      title: "Connecting...",
      message: `Attempting to connect to ${ssid}`,
    });

    const result = await executeNmcliCommand("device wifi connect", [`"${ssid}"`, "password", password]);

    if (result.success) {
      await showToast({
        title: "Connection Successful",
        message: `Successfully connected to ${ssid}`,
      });
      return true;
    } else {
      await showToast({
        title: "Connection Failed",
        message: result.error || "Could not connect to the network.",
      });
    }

    return false;
  };

  return (
    <PasswordFieldForm
      navigationTitle={`Save password and connect to ${ssid}`}
      onSubmit={handleConnect}
    />
  );
}
