import { showToast } from "@vicinae/api";
import { executeNmcliCommand } from "../utils/execute-nmcli";
import type { SavedNetwork } from "../utils/wifi-helpers-nmcli";
import PasswordFieldForm from "./PasswordFieldForm";

interface ChangePasswordFormProps {
  network: SavedNetwork;
  onDone?: () => void;
}

/**
 * Quote a value for safe interpolation into the shell command string
 * built by executeNmcliCommand.
 */
const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

export default function ChangePasswordForm({
  network,
  onDone,
}: ChangePasswordFormProps) {
  const handleSubmit = async (password: string) => {
    await showToast({
      title: "Updating Password...",
      message: `Updating password for ${network.name}`,
    });

    const modifyResult = await executeNmcliCommand("connection modify", [
      shellQuote(network.uuid),
      "wifi-sec.psk-flags",
      "0",
      "wifi-sec.psk",
      shellQuote(password),
    ]);

    if (!modifyResult.success) {
      await showToast({
        title: "Failed to Update Password",
        message:
          modifyResult.error || `Could not update password for ${network.name}`,
      });
      return false;
    }

    const activationResult = await executeNmcliCommand("connection up", [
      shellQuote(network.uuid),
    ]);

    if (activationResult.success) {
      await showToast({
        title: "Password Updated",
        message: `Successfully updated password for ${network.name}`,
      });
    } else {
      await showToast({
        title: "Password Saved",
        message: `Password updated, but ${network.name} could not be reconnected: ${
          activationResult.error || "unknown error"
        }`,
      });
    }

    return true;
  };

  return (
    <PasswordFieldForm
      navigationTitle={`Save password and connect to ${network.name}`}
      onSubmit={handleSubmit}
      onDone={onDone}
    />
  );
}
