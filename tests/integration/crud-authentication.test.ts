// Runtime validation coverage for authenticated CRUD route handlers.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createClient: vi.fn(),
  createAdminClient: vi.fn(),
  getCurrentLawyer: vi.fn(),
  extractTasksFromText: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/utils/supabase/server", () => ({
  createClient: mocks.createClient,
}));
vi.mock("@/utils/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));
vi.mock("@/utils/supabase/dal", () => ({
  getCurrentLawyer: mocks.getCurrentLawyer,
}));
vi.mock("@/utils/ai/extract-tasks", () => ({
  extractTasksFromText: mocks.extractTasksFromText,
}));

import { POST as analyzePost } from "../../app/api/files/analyze/route";
import { POST as uploadPost } from "../../app/api/files/upload/route";

describe("CRUD route authentication and tenant boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({});
    mocks.getCurrentLawyer.mockResolvedValue(null);
  });

  it("rejects unauthenticated analysis requests before reading the body", async () => {
    const from = vi.fn();
    mocks.createClient.mockReturnValue({ from });
    const response = await analyzePost(
      new Request("http://localhost/api/files/analyze", {
        method: "POST",
        body: "not-json",
      }),
    );

    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
    expect(mocks.extractTasksFromText).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated uploads before rate limiting or storage writes", async () => {
    const rpc = vi.fn();
    const from = vi.fn();
    mocks.createClient.mockReturnValue({ rpc, from });
    const response = await uploadPost(
      new Request("http://localhost/api/files/upload", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("does not analyze a file outside the authenticated firm's scope", async () => {
    const fileQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    const supabase = { from: vi.fn(() => fileQuery) };
    mocks.createClient.mockReturnValue(supabase);
    mocks.getCurrentLawyer.mockResolvedValue({
      id: 7,
      firm_id: "firm-1",
      full_name: "Test Lawyer",
      role: "lawyer",
      firm_name: "Test Firm",
    });

    const response = await analyzePost(
      new Request("http://localhost/api/files/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: 99, text: "Some document text" }),
      }),
    );

    expect(response.status).toBe(404);
    expect(fileQuery.eq).toHaveBeenCalledWith("firm_id", "firm-1");
    expect(mocks.extractTasksFromText).not.toHaveBeenCalled();
  });
});
