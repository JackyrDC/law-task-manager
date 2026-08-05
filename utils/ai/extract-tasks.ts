import "server-only";
import { InferenceClient } from "@huggingface/inference";
import { z } from "zod";

const MODEL = "Qwen/Qwen3.6-35B-A3B";
const MAX_INPUT_CHARS = 15_000;

const ProposedTaskSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().nullable(),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  priority: z.enum(["alta", "media", "baja"]),
  source_excerpt: z.string().min(1),
  confidence: z.number().min(0).max(1),
});

const ProposedTasksSchema = z.array(ProposedTaskSchema);

export type ProposedTask = z.infer<typeof ProposedTaskSchema>;

const client = new InferenceClient(process.env.HF_TOKEN);

function buildSystemPrompt(): string {
  return `You extract actionable legal tasks from a law firm case document.

Respond with ONLY a raw JSON array (no markdown fences, no commentary) of task objects. Each object has exactly these fields:
- "title": short English string describing the task
- "description": English string with more detail, or null
- "due_date": a date in "YYYY-MM-DD" format ONLY if the document explicitly states one, otherwise null. Never invent a date.
- "priority": exactly one of these three literal words: "alta", "media", "baja" (required verbatim by the system, not a language choice)
- "source_excerpt": a short excerpt copied VERBATIM (character for character) from the provided document text that justifies this task. Do not paraphrase or translate it.
- "confidence": a number between 0 and 1

If the document contains no actionable tasks, respond with an empty array: []`;
}

function stripThinkingBlock(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function parseJsonArray(raw: string): unknown {
  const withoutFences = stripThinkingBlock(raw)
    .replace(/^```(?:json)?\n?/, "")
    .replace(/\n?```$/, "");
  return JSON.parse(withoutFences);
}

async function callModel(text: string, previousError?: string): Promise<string> {
  const messages = [
    { role: "system", content: buildSystemPrompt() },
    { role: "user", content: text },
  ];

  if (previousError) {
    messages.push({
      role: "user",
      content: `Your previous response failed validation with this error. Respond again with a corrected JSON array only:\n${previousError}`,
    });
  }

  const response = await client.chatCompletion({
    model: MODEL,
    messages,
    temperature: 0.1,
    max_tokens: 2000,
    repetition_penalty: 1.0,
    reasoning_effort: "none",
  });

  return response.choices[0]?.message?.content ?? "";
}

function safeParseModelOutput(
  raw: string,
): { success: true; data: ProposedTask[] } | { success: false; error: string } {
  let json: unknown;
  try {
    json = parseJsonArray(raw);
  } catch {
    return { success: false, error: "Response was not valid JSON." };
  }

  const result = ProposedTasksSchema.safeParse(json);
  if (!result.success) {
    return { success: false, error: result.error.message };
  }
  return { success: true, data: result.data };
}

export async function extractTasksFromText(text: string): Promise<ProposedTask[]> {
  const truncated = text.slice(0, MAX_INPUT_CHARS);

  let raw = await callModel(truncated);
  let result = safeParseModelOutput(raw);

  if (!result.success) {
    raw = await callModel(truncated, result.error);
    result = safeParseModelOutput(raw);
  }

  if (!result.success) {
    return [];
  }

  return result.data.filter((task) => truncated.includes(task.source_excerpt));
}
