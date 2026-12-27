import { Action, ActionPanel, Color, List } from "@vicinae/api";
import { bytes, count, kindOf, look } from "./format";
import { Download, Queue, setQueue } from "./mdm";
import { attempt, ProblemView, useListing } from "./use-listing";

function Waiting({ queue, downloads }: { queue: Queue; downloads: Download[] }) {
  const waiting = queue.ids.flatMap((id) => downloads.find((d) => d.id === id) ?? []);
  return (
    <List.Item.Detail
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.Label title={queue.name} text={waiting.length ? count(waiting.length, "download") : "Empty"} />
          <List.Item.Detail.Metadata.Separator />
          {waiting.slice(0, 20).map((d) => (
            <List.Item.Detail.Metadata.Label key={d.id} title={d.file} icon={`files/${kindOf(d)}.png`} text={d.size ? bytes(d.size) : look(d).label} />
          ))}
        </List.Item.Detail.Metadata>
      }
    />
  );
}

export default function Queues() {
  const { data, error, reload } = useListing();
  if (error) return <List><ProblemView error={error} reload={reload} /></List>;
  return (
    <List isLoading={!data} isShowingDetail={Boolean(data?.queues.length)} searchBarPlaceholder="Search queues">
      {data?.queues.map((queue) => (
        <List.Item
          key={queue.name}
          icon={queue.running ? "icons/start.svg" : "icons/waiting.svg"}
          title={queue.name}
          detail={<Waiting queue={queue} downloads={data.downloads} />}
          accessories={[{ tag: { value: queue.running ? "Running" : "Stopped", color: queue.running ? Color.Green : Color.SecondaryText } }]}
          actions={
            <ActionPanel>
              <Action
                title={queue.running ? "Stop Queue" : "Start Queue"}
                icon={queue.running ? "icons/stop.svg" : "icons/start.svg"}
                onAction={() =>
                  attempt(queue.running ? "Stopping" : "Starting", async () => {
                    await setQueue(queue.name, !queue.running);
                    return queue.running ? "Queue stopped" : "Queue started";
                  }).then(reload)
                }
              />
            </ActionPanel>
          }
        />
      ))}
      <List.EmptyView icon="logo.png" title={data ? "No queues" : "Reading queues"} />
    </List>
  );
}
