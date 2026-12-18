import type { LaunchProps } from "@vicinae/api";
import { WebAppForm } from "./components/web-app-form";

export default function InstallWebApp(
	props: LaunchProps<{ arguments: { url?: string } }>,
) {
	return <WebAppForm initialUrl={props.arguments.url} />;
}
