"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  PRIORITY_LABELS,
  STATUS_BORDER_COLORS,
  STATUS_LABELS,
} from "@/utils/tasks/labels";
import {
  deleteTask,
  updateTask,
  updateTaskStatus,
  type TaskPriority,
  type TaskStatus,
} from "./actions";

type Task = {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  source_excerpt: string | null;
  created_by_ai: boolean;
};

type TaskRowProps = {
  task: Task;
  caseId: number;
};

export function TaskRow({ task, caseId }: TaskRowProps) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  async function handleStatusChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const status = event.target.value as TaskStatus;
    setIsBusy(true);
    try {
      await updateTaskStatus(task.id, caseId, status);
      router.refresh();
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDelete() {
    setIsBusy(true);
    try {
      await deleteTask(task.id, caseId);
      router.refresh();
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSave(formData: FormData) {
    const title = String(formData.get("title") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const dueDate = String(formData.get("due_date") ?? "").trim();
    const priority = formData.get("priority") as TaskPriority;

    setIsBusy(true);
    try {
      await updateTask(task.id, caseId, {
        title,
        description: description || null,
        dueDate: dueDate || null,
        priority,
      });
      setIsEditing(false);
      router.refresh();
    } finally {
      setIsBusy(false);
    }
  }

  if (isEditing) {
    return (
      <form
        action={handleSave}
        className={`flex flex-col gap-2 rounded-lg border-2 bg-white p-4 dark:bg-zinc-950 ${STATUS_BORDER_COLORS[task.status] ?? "border-zinc-300 dark:border-zinc-700"}`}
      >
        <input
          name="title"
          defaultValue={task.title}
          required
          className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
        />
        <textarea
          name="description"
          defaultValue={task.description ?? ""}
          rows={2}
          className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
        />
        <div className="flex gap-2">
          <input
            type="date"
            name="due_date"
            defaultValue={task.due_date ?? ""}
            className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
          />
          <select
            name="priority"
            defaultValue={task.priority}
            className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
          >
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={isBusy}
            className="rounded-full bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
          >
            Save
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setIsEditing(false)}
            className="rounded-full border border-black/[.08] px-4 py-1.5 text-xs font-medium transition-colors hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-[#1a1a1a]"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      className={`flex flex-col gap-2 rounded-lg border-2 bg-white p-4 dark:bg-zinc-950 ${STATUS_BORDER_COLORS[task.status] ?? "border-zinc-300 dark:border-zinc-700"}`}
    >
      <div className="flex items-center justify-between gap-4">
        <span className="font-medium text-black dark:text-zinc-50">
          {task.title}
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          {PRIORITY_LABELS[task.priority] ?? task.priority}
        </span>
      </div>

      {task.description && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {task.description}
        </p>
      )}

      {task.due_date && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Due {task.due_date}
        </p>
      )}

      {task.source_excerpt && (
        <p className="text-xs italic text-zinc-500 dark:text-zinc-500">
          &quot;{task.source_excerpt}&quot;
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={task.status}
          disabled={isBusy}
          onChange={handleStatusChange}
          className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-xs text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
        >
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => setIsEditing(true)}
          className="rounded-full border border-black/[.08] px-4 py-1.5 text-xs font-medium transition-colors hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-[#1a1a1a]"
        >
          Edit
        </button>
        <button
          type="button"
          disabled={isBusy}
          onClick={handleDelete}
          className="rounded-full border border-black/[.08] px-4 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-white/[.145] dark:text-red-400 dark:hover:bg-red-950"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
