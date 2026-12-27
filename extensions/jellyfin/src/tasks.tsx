import { Action, ActionPanel, Icon, List } from "@vicinae/api";
import { useEffect } from "react";
import { Api, Task } from "./api";
import { run, useLoad } from "./media";
import { SignedIn } from "./signed-in";

function Tasks({ jellyfin }: { jellyfin: Api }) {
  const { data, isLoading, error, reload } = useLoad<Task[]>(() => jellyfin.tasks(), [], []);
  useEffect(() => {
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, []);
  return (
    <List isLoading={isLoading && data.length === 0}>
      {data.map((task) => {
        const running = task.State === "Running";
        return (
          <List.Item
            key={task.Id}
            icon={running ? Icon.CircleProgress : Icon.Circle}
            title={task.Name}
            subtitle={task.Category}
            accessories={running ? [{ text: `${Math.round(task.CurrentProgressPercentage ?? 0)}%` }] : []}
            actions={
              <ActionPanel>
                <Action
                  title={running ? "Stop Task" : "Run Task"}
                  icon={running ? Icon.Stop : Icon.Play}
                  onAction={() => run(running ? "Stopping" : "Started", () => jellyfin.setTask(task.Id, !running)).then(reload)}
                />
              </ActionPanel>
            }
          />
        );
      })}
      <List.EmptyView title={error ?? "No tasks"} />
    </List>
  );
}

export default function Command() {
  return <SignedIn>{(jellyfin) => <Tasks jellyfin={jellyfin} />}</SignedIn>;
}
