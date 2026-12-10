import {
  Action,
  ActionPanel,
  Alert,
  Color,
  confirmAlert,
  Form,
  Icon,
  Keyboard,
  List,
  showToast,
  Toast,
  useNavigation,
} from "@vicinae/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isToday, loadTasks, newTask, saveTasks, Task } from "./storage";

export default function TodoCommand() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchText, setSearchText] = useState("");

  useEffect(() => {
    loadTasks()
      .then(setTasks)
      .catch((error: unknown) =>
        showToast({
          style: Toast.Style.Failure,
          title: "Could not load tasks",
          message: String(error),
        }),
      )
      .finally(() => setIsLoading(false));
  }, []);

  const update = useCallback((next: Task[]) => {
    setTasks(next);
    saveTasks(next).catch((error: unknown) =>
      showToast({
        style: Toast.Style.Failure,
        title: "Could not save tasks",
        message: String(error),
      }),
    );
  }, []);

  const query = searchText.trim();
  const lowerQuery = query.toLowerCase();

  const { pending, done } = useMemo(() => {
    const visible = lowerQuery
      ? tasks.filter((t) => t.title.toLowerCase().includes(lowerQuery))
      : tasks;
    return {
      pending: visible.filter((t) => !t.done),
      done: visible.filter((t) => t.done),
    };
  }, [tasks, lowerQuery]);

  const totalDone = tasks.filter((t) => t.done).length;

  function add() {
    if (!query) return;
    update([...tasks, newTask(query)]);
    setSearchText("");
  }

  function toggle(task: Task) {
    update(
      tasks.map((t) => {
        if (t.id !== task.id) return t;
        if (t.done) {
          const reopened: Task = { ...t, done: false };
          delete reopened.completedAt;
          return reopened;
        }
        return { ...t, done: true, completedAt: new Date().toISOString() };
      }),
    );
  }

  function rename(task: Task, title: string) {
    update(tasks.map((t) => (t.id === task.id ? { ...t, title } : t)));
  }

  async function remove(task: Task) {
    const confirmed = await confirmAlert({
      title: "Delete task?",
      message: `"${task.title}" will be removed.`,
      primaryAction: {
        title: "Delete",
        style: Alert.ActionStyle.Destructive,
      },
    });
    if (!confirmed) return;
    // Functional update: the list may have changed while the alert was open.
    setTasks((current) => {
      const next = current.filter((t) => t.id !== task.id);
      saveTasks(next).catch((error: unknown) =>
        showToast({
          style: Toast.Style.Failure,
          title: "Could not save tasks",
          message: String(error),
        }),
      );
      return next;
    });
  }

  function move(task: Task, direction: -1 | 1) {
    // Move among tasks with the same status so the order inside each section changes.
    const peers = tasks.filter((t) => t.done === task.done);
    const peerIndex = peers.findIndex((t) => t.id === task.id);
    const target = peers[peerIndex + direction];
    if (!target) return;
    const next = [...tasks];
    const a = next.findIndex((t) => t.id === task.id);
    const b = next.findIndex((t) => t.id === target.id);
    [next[a], next[b]] = [target, task];
    update(next);
  }

  function clearCompleted() {
    update(tasks.filter((t) => !t.done));
  }

  async function clearAll() {
    const confirmed = await confirmAlert({
      title: "Delete all tasks?",
      message: "This removes every task, pending and completed.",
      primaryAction: {
        title: "Delete All",
        style: Alert.ActionStyle.Destructive,
      },
    });
    if (confirmed) update([]);
  }

  const globalActions = (
    <ActionPanel.Section>
      {totalDone > 0 && (
        <Action
          title="Clear Completed"
          icon={Icon.Eraser}
          shortcut={{ modifiers: ["ctrl", "shift"], key: "x" }}
          onAction={clearCompleted}
        />
      )}
      {tasks.length > 0 && (
        <Action
          title="Delete All Tasks"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={
            Keyboard.Shortcut.Common.RemoveAll as unknown as Keyboard.Shortcut
          }
          onAction={clearAll}
        />
      )}
    </ActionPanel.Section>
  );

  function renderTask(task: Task) {
    const accessories: List.Item.Accessory[] = [];
    if (!task.done && !isToday(task.createdAt)) {
      accessories.push({
        tag: { value: "Carried over", color: Color.Orange },
        tooltip: "Added on a previous day",
      });
    }
    if (task.done && task.completedAt) {
      accessories.push({
        text: new Date(task.completedAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    }

    return (
      <List.Item
        key={task.id}
        title={task.title}
        icon={
          task.done
            ? { source: Icon.CheckCircle, tintColor: Color.Green }
            : Icon.Circle
        }
        accessories={accessories}
        actions={
          <ActionPanel>
            <ActionPanel.Section>
              <Action
                title={task.done ? "Mark as Pending" : "Mark as Done"}
                icon={task.done ? Icon.Circle : Icon.CheckCircle}
                onAction={() => toggle(task)}
              />
              <Action.Push
                title="Edit Task"
                icon={Icon.Pencil}
                shortcut={{ modifiers: ["ctrl"], key: "e" }}
                target={
                  <EditTaskForm
                    task={task}
                    onSave={(title) => rename(task, title)}
                  />
                }
              />
              {query && (
                <Action
                  title={`Add "${query}"`}
                  icon={Icon.Plus}
                  onAction={add}
                />
              )}
              <Action
                title="Delete Task"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={{ modifiers: ["ctrl"], key: "x" }}
                onAction={() => remove(task)}
              />
            </ActionPanel.Section>
            <ActionPanel.Section>
              <Action
                title="Move Up"
                icon={Icon.ArrowUp}
                shortcut={{ modifiers: ["alt"], key: "arrowUp" }}
                onAction={() => move(task, -1)}
              />
              <Action
                title="Move Down"
                icon={Icon.ArrowDown}
                shortcut={{ modifiers: ["alt"], key: "arrowDown" }}
                onAction={() => move(task, 1)}
              />
              <Action.CopyToClipboard title="Copy Task" content={task.title} />
            </ActionPanel.Section>
            {globalActions}
          </ActionPanel>
        }
      />
    );
  }

  const hasExactMatch = tasks.some((t) => t.title.toLowerCase() === lowerQuery);

  return (
    <List
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      filtering={false}
      searchBarPlaceholder="Type a task and press Enter to add it, or filter your tasks"
      navigationTitle={`${totalDone}/${tasks.length} done`}
    >
      {query && !hasExactMatch && (
        <List.Section title="New Task">
          <List.Item
            title={`Add "${query}"`}
            icon={{ source: Icon.Plus, tintColor: Color.Blue }}
            actions={
              <ActionPanel>
                <Action title="Add Task" icon={Icon.Plus} onAction={add} />
                {globalActions}
              </ActionPanel>
            }
          />
        </List.Section>
      )}

      {!isLoading && tasks.length === 0 && !query && (
        <List.EmptyView
          icon={Icon.CheckCircle}
          title="Nothing to do yet"
          description="Type a task in the search bar and press Enter to add it."
        />
      )}

      <List.Section title="To Do" subtitle={String(pending.length)}>
        {pending.map(renderTask)}
      </List.Section>
      <List.Section title="Done Today" subtitle={String(done.length)}>
        {done.map(renderTask)}
      </List.Section>
    </List>
  );
}

function EditTaskForm({
  task,
  onSave,
}: {
  task: Task;
  onSave: (title: string) => void;
}) {
  const { pop } = useNavigation();
  const [error, setError] = useState<string | undefined>();

  return (
    <Form
      navigationTitle="Edit Task"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save"
            icon={Icon.Check}
            onSubmit={(values) => {
              const title = String(values["title"] ?? "").trim();
              if (!title) {
                setError("Task can't be empty");
                return false;
              }
              onSave(title);
              pop();
              return true;
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="title"
        title="Task"
        defaultValue={task.title}
        {...(error ? { error } : {})}
        onChange={() => setError(undefined)}
      />
    </Form>
  );
}
