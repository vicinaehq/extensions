import type { LaunchProps } from "@vicinae/api";
import { EventForm } from "./components/EventForm";

interface CreateEventArguments {
  when?: string;
}

interface CreateEventContext {
  phrase?: string;
  when?: string;
  title?: string;
}

type Props = LaunchProps<{ arguments: CreateEventArguments; launchContext?: CreateEventContext }>;

export default function CreateEvent(props: Props) {
  const ctx = props.launchContext ?? {};
  const phrase = (ctx.phrase ?? ctx.when ?? props.arguments?.when ?? props.fallbackText ?? "").trim();
  const title = (ctx.title ?? "").trim();
  return <EventForm initialPhrase={phrase} initialTitle={title} />;
}
