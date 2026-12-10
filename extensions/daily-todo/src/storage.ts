import { LocalStorage } from "@vicinae/api";

export type Task = {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
  completedAt?: string;
};

const STORAGE_KEY = "tasks";

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isToday(iso: string): boolean {
  return dayKey(new Date(iso)) === dayKey(new Date());
}

function isTask(value: unknown): value is Task {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["id"] === "string" &&
    typeof v["title"] === "string" &&
    typeof v["done"] === "boolean" &&
    typeof v["createdAt"] === "string"
  );
}

/**
 * Loads the task list. Tasks completed on a previous day are dropped so each
 * day starts clean, while unfinished tasks carry over until they are done.
 */
export async function loadTasks(): Promise<Task[]> {
  const raw = await LocalStorage.getItem<string>(STORAGE_KEY);
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const tasks = parsed.filter(isTask);
  const kept = tasks.filter(
    (t) => !t.done || (t.completedAt !== undefined && isToday(t.completedAt)),
  );
  if (kept.length !== tasks.length) await saveTasks(kept);
  return kept;
}

export async function saveTasks(tasks: Task[]): Promise<void> {
  await LocalStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

export function newTask(title: string): Task {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: title.trim(),
    done: false,
    createdAt: new Date().toISOString(),
  };
}

export async function addTask(title: string): Promise<Task> {
  const task = newTask(title);
  const tasks = await loadTasks();
  await saveTasks([...tasks, task]);
  return task;
}
