/**
 * A small client for Google's Gemini Interactions API. It asks Google not to
 * store requests, and it only runs the tools it is given.
 */
import { z } from "zod";
import { HttpError } from "./errors.ts";

const URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const TIMEOUT_MS = 30_000;
const MAX_ROUNDS = 8;

/** The AI service gave no usable answer, so the built-in answers take over. */
export class AiUnavailable extends Error {}

export interface GeminiTool {
  name: string;
  description?: string;
  input_schema?: unknown;
  parse(input: unknown): any;
  run(input: any): unknown;
}

const stepSchema = z.looseObject({ type: z.string() });
const responseSchema = z.object({ status: z.string(), steps: z.array(stepSchema) });
const callSchema = z.object({ id: z.string(), name: z.string(), arguments: z.unknown() });
const outputSchema = z.object({ content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })) });
type Step = Record<string, unknown> & { type: string };

/** Gemini accepts a subset of JSON Schema. */
const plain = (schema: unknown) =>
  JSON.parse(JSON.stringify(schema, (k, v) => (k === "$schema" || k === "propertyNames" ? undefined : v)));

async function interact(body: Record<string, unknown>) {
  const send = () =>
    fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
      body: JSON.stringify({ ...body, store: false }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  let r: Response;
  let data: unknown;
  try {
    r = await send();
    // Safe to repeat: a request only produces text. Tools run here, not at Google.
    if (r.status >= 500) r = await send();
    data = r.ok ? await r.json() : null;
  } catch (e) {
    throw new AiUnavailable(`Gemini could not be reached (${e instanceof Error ? e.name : "unknown"})`);
  }
  if (!r.ok) throw new AiUnavailable(`Gemini answered ${r.status}`);
  const parsed = responseSchema.safeParse(data);
  if (!parsed.success) throw new AiUnavailable("Gemini sent an unexpected response");
  return parsed.data;
}

const textOf = (steps: Step[]) =>
  steps
    .filter((s) => s.type === "model_output")
    .flatMap((s) => outputSchema.safeParse(s).data?.content ?? [])
    .flatMap((x) => (x.type === "text" && x.text ? [x.text] : []))
    .join("\n")
    .trim();

export async function geminiJson<T extends z.ZodType>(
  o: { model: string; system: string; input: string; schema: T; thinking: "low" | "medium" },
): Promise<z.output<T>> {
  const r = await interact({
    model: o.model,
    system_instruction: o.system,
    input: o.input,
    generation_config: { thinking_level: o.thinking },
    response_format: { type: "text", mime_type: "application/json", schema: plain(z.toJSONSchema(o.schema)) },
  });
  if (r.status !== "completed") throw new AiUnavailable(`Gemini stopped with status ${r.status}`);
  let json: unknown;
  try {
    json = JSON.parse(textOf(r.steps));
  } catch {
    throw new AiUnavailable("Gemini did not return JSON");
  }
  const parsed = o.schema.safeParse(json);
  if (!parsed.success) throw new AiUnavailable("Gemini's answer did not match the schema");
  return parsed.data;
}

async function runTool(tools: GeminiTool[], call: z.infer<typeof callSchema>) {
  const tool = tools.find((t) => t.name === call.name);
  let text: string;
  let failed = false;
  try {
    if (!tool) throw new HttpError(404, "There is no such tool");
    text = String(await tool.run(tool.parse(call.arguments)));
  } catch (e) {
    failed = true;
    if (e instanceof HttpError) text = e.message;
    else if (e instanceof z.ZodError) text = `Invalid input: ${e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
    else {
      console.error(e);
      text = "The tool failed";
    }
  }
  return { type: "function_result", name: call.name, call_id: call.id, result: [{ type: "text", text }], ...(failed ? { is_error: true } : {}) };
}

export async function geminiChat(o: {
  model: string;
  system: string;
  history: { role: "user" | "assistant"; content: string }[];
  tools: GeminiTool[];
}): Promise<string> {
  const steps: Step[] = o.history.map((m) => ({
    type: m.role === "user" ? "user_input" : "model_output",
    content: [{ type: "text", text: m.content }],
  }));
  const tools = o.tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: plain(t.input_schema) }));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const r = await interact({
      model: o.model,
      system_instruction: o.system,
      input: steps,
      tools,
      generation_config: { thinking_level: "medium" },
    });
    if (r.status !== "completed" && r.status !== "requires_action") throw new AiUnavailable(`Gemini stopped with status ${r.status}`);
    const calls = r.steps.filter((s) => s.type === "function_call").map((s) => callSchema.safeParse(s));
    if (calls.some((x) => !x.success)) throw new AiUnavailable("Gemini sent an invalid tool call");
    if (!calls.length) {
      const reply = textOf(r.steps);
      if (!reply) throw new AiUnavailable("Gemini sent an empty answer");
      return reply;
    }
    // The model's own steps must go back unchanged, including its signatures.
    steps.push(...r.steps);
    // One at a time, so two payments are never requested together.
    for (const x of calls) steps.push(await runTool(o.tools, x.data!));
  }
  throw new AiUnavailable("Gemini used too many steps");
}
