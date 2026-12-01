# Daily Todo

A [Vicinae](https://github.com/vicinaehq/vicinae) extension for a quick to-do list of the things you need to get done today.

## Features

- **Add from the search bar** - type a task and press `Enter`; no forms
- **Check tasks off** - `Enter` on a task toggles it between To Do and Done Today
- **Fresh every day** - tasks completed on a previous day disappear automatically; unfinished ones carry over with a "Carried over" tag
- **Quick add command** - `Add Task` adds a task without opening the list
- **Filter** - typing also filters the list, so you can find a task and check it off

## Usage

| Action                 | What it does                      |
| ---------------------- | --------------------------------- |
| Type + `Enter`         | Adds the typed text as a new task |
| `Enter` on a task      | Marks it as done / pending        |
| `Ctrl` + `E`           | Edits the task                    |
| `Ctrl` + `X`           | Deletes the task                  |
| `Alt` + `↑` / `↓`      | Moves the task up or down         |
| `Ctrl` + `Shift` + `X` | Clears completed tasks            |

## How it works

Tasks are stored locally with Vicinae's `LocalStorage`; nothing leaves your machine.

## Development

```sh
npm install
npm run dev
```
