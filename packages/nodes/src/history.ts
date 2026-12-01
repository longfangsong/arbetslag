import type { History, ToolCall } from "./conversation";

function fallbackCallId(entryIndex: number, callIndex: number): string {
  return `call_${entryIndex}_${callIndex}`;
}

/** Tool call ids are optional in the stored history; give every call and result a stable id so the API can pair them. */
export function normalizeToolCallIds(history: History): History {
  const normalized: History = history.map((entry) => ({ ...entry }));
  for (const [entryIndex, entry] of normalized.entries()) {
    if (entry.role === "assistant" && entry.tool_calls !== undefined) {
      entry.tool_calls = entry.tool_calls.map((call, callIndex) => ({
        ...call,
        id: call.id ?? fallbackCallId(entryIndex, callIndex),
      }));
    }
  }
  for (const [entryIndex, entry] of normalized.entries()) {
    if (entry.role !== "tool" || entry.tool_call_id !== undefined) {
      continue;
    }
    let assistant: History[number] | undefined;
    for (let index = entryIndex - 1; index >= 0; index--) {
      const candidate = normalized[index];
      if (candidate?.role === "assistant") {
        assistant = candidate;
        break;
      }
    }
    if (assistant?.role !== "assistant") {
      continue;
    }
    const unanswered = (assistant.tool_calls ?? []).find(
      (call) =>
        !normalized.some(
          (other) => other.role === "tool" && other.tool_call_id === call.id,
        ),
    );
    entry.tool_call_id = unanswered?.id;
  }
  return normalized;
}

/**
 * Tool calls of the trailing assistant entry that have no result yet, with stable ids.
 * Empty unless the conversation ends with a tool call batch.
 */
export function pendingToolCalls(rawHistory: History): Array<ToolCall> {
  const history = normalizeToolCallIds(rawHistory);
  const last = history.at(-1);
  if (last?.role !== "assistant" || last.tool_calls === undefined) {
    return [];
  }
  const answered = new Set(
    history.flatMap((entry) =>
      entry.role === "tool" && entry.tool_call_id !== undefined
        ? [entry.tool_call_id]
        : [],
    ),
  );
  return last.tool_calls.filter(
    (call) => call.id === undefined || !answered.has(call.id),
  );
}

/**
 * The model should only run when the conversation has something to answer: the last
 * entry is user content, or the trailing tool results answer every pending tool call.
 */
export function shouldComplete(rawHistory: History): boolean {
  const history = normalizeToolCallIds(rawHistory);
  const last = history.at(-1);
  if (last === undefined) {
    return false;
  }
  if (last.role === "user") {
    return true;
  }
  if (last.role !== "tool") {
    return false;
  }
  const resultIds = new Set<string>();
  let index = history.length - 1;
  while (index >= 0) {
    const entry = history[index];
    if (entry?.role !== "tool") {
      break;
    }
    if (entry.tool_call_id !== undefined) {
      resultIds.add(entry.tool_call_id);
    }
    index--;
  }
  const assistant = history[index];
  const calls =
    assistant?.role === "assistant" ? (assistant.tool_calls ?? []) : [];
  return (
    calls.length > 0 &&
    calls.every((call) => call.id !== undefined && resultIds.has(call.id))
  );
}
