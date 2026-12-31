"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  PRIORITY_LABELS,
  STATUS_PILL_CLASSES,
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
        className="task-card"
      >
        <input
          name="title"
          defaultValue={task.title}
          required
          className="field"
        />
        <textarea
          name="description"
          defaultValue={task.description ?? ""}
          rows={2}
          className="field"
        />
        <div className="flex gap-2">
          <input
            type="date"
            name="due_date"
            defaultValue={task.due_date ?? ""}
            className="field field-compact"
          />
          <select
            name="priority"
            defaultValue={task.priority}
            className="field field-compact"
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
            className="button-primary"
          >
            Save
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setIsEditing(false)}
            className="button-secondary"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      className="task-card"
    >
      <div className="flex items-center justify-between gap-4">
        <span className="font-semibold">
          {task.title}
        </span>
        <span className="pill">
          {PRIORITY_LABELS[task.priority] ?? task.priority}
        </span>
      </div>

      {task.description && (
        <p className="muted-text text-sm">
          {task.description}
        </p>
      )}

      {task.due_date && (
        <p className="muted-text text-xs">Due {task.due_date}</p>
      )}

      {task.source_excerpt && (
        <p className="quote-card">
          &quot;{task.source_excerpt}&quot;
        </p>
      )}

      <div className="task-actions">
        <select
          value={task.status}
          disabled={isBusy}
          onChange={handleStatusChange}
          className="field field-compact"
        >
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className={`pill ${STATUS_PILL_CLASSES[task.status] ?? ""}`}>
            {STATUS_LABELS[task.status] ?? task.status}
        </span>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => setIsEditing(true)}
            className="button-secondary"
        >
          Edit
        </button>
        <button
          type="button"
          disabled={isBusy}
          onClick={handleDelete}
          className="button-danger"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
