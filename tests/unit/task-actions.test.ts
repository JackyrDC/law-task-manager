// Runtime validation coverage for task action authorization.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createClient: vi.fn(),
  getCurrentLawyer: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/utils/supabase/server", () => ({
  createClient: mocks.createClient,
}));
vi.mock("@/utils/supabase/dal", () => ({
  getCurrentLawyer: mocks.getCurrentLawyer,
}));

import {
  createTask,
  deleteTask,
  updateTask,
  updateTaskStatus,
} from "../../app/cases/[id]/actions";

type QueryResult = {
  data: { id: string | number } | null;
  error: Error | null;
};

function createQuery(result: QueryResult) {
  const chain = vi.fn();
  const query = {
    insert: chain,
    update: chain,
    delete: chain,
    eq: chain,
    select: chain,
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  chain.mockReturnValue(query);
  return query;
}

describe("task action authorization", () => {
  const lawyer = {
    id: 7,
    firm_id: "firm-1",
    full_name: "Test Lawyer",
    role: "lawyer",
    firm_name: "Test Firm",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({});
    mocks.getCurrentLawyer.mockResolvedValue(lawyer);
  });

  it.each([
    ["updateTask", () =>
      updateTask("task-1", 42, {
        title: "Updated task",
        description: null,
        dueDate: null,
        priority: "media",
      })],
    ["updateTaskStatus", () => updateTaskStatus("task-1", 42, "completada")],
    ["deleteTask", () => deleteTask("task-1", 42)],
  ])("%s rejects calls without an authenticated lawyer", async (_name, action) => {
    mocks.getCurrentLawyer.mockResolvedValueOnce(null);
    const from = vi.fn();
    mocks.createClient.mockReturnValue({ from });

    await expect(action()).rejects.toThrow("Not authenticated");

    expect(from).not.toHaveBeenCalled();
  });

  it("creates tasks only for a case in the lawyer's firm", async () => {
    const caseQuery = createQuery({ data: null, error: null });
    const from = vi.fn(() => caseQuery);
    mocks.createClient.mockReturnValue({ from });

    const formData = new FormData();
    formData.set("title", "Review filing");

    await expect(createTask(42, formData)).rejects.toThrow(
      "Case not found or not authorized",
    );

    expect(from).toHaveBeenCalledWith("cases");
    expect(caseQuery.eq).toHaveBeenCalledWith("firm_id", lawyer.firm_id);
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("scopes updates and deletes to the authenticated firm's case", async () => {
    const query = createQuery({ data: { id: "task-1" }, error: null });
    const from = vi.fn(() => query);
    mocks.createClient.mockReturnValue({ from });

    await updateTask("task-1", 42, {
      title: "Updated task",
      description: null,
      dueDate: null,
      priority: "media",
    });

    expect(query.eq).toHaveBeenCalledWith("id", "task-1");
    expect(query.eq).toHaveBeenCalledWith("case_id", 42);
    expect(query.eq).toHaveBeenCalledWith("firm_id", lawyer.firm_id);

    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({});
    mocks.getCurrentLawyer.mockResolvedValue(lawyer);
    const statusQuery = createQuery({ data: { id: "task-1" }, error: null });
    mocks.createClient.mockReturnValue({ from: vi.fn(() => statusQuery) });

    await updateTaskStatus("task-1", 42, "completada");

    expect(statusQuery.eq).toHaveBeenCalledWith("case_id", 42);
    expect(statusQuery.eq).toHaveBeenCalledWith("firm_id", lawyer.firm_id);

    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({});
    mocks.getCurrentLawyer.mockResolvedValue(lawyer);
    const deleteQuery = createQuery({ data: { id: "task-1" }, error: null });
    mocks.createClient.mockReturnValue({ from: vi.fn(() => deleteQuery) });

    await deleteTask("task-1", 42);

    expect(deleteQuery.eq).toHaveBeenCalledWith("case_id", 42);
    expect(deleteQuery.eq).toHaveBeenCalledWith("firm_id", lawyer.firm_id);
  });
});
