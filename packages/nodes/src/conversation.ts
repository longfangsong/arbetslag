import { newId, type Message, type NodeDefinition } from "@arbetslag/kernel";
import { z } from "zod";
import type { StepOutput } from "../../kernel/src/nodeDefinition";

export const toolCallSchema = z.object({
    id: z.string().optional(),
    tool_name: z.string(),
    arguments: z.record(z.string(), z.any()),
});

export type ToolCall = z.infer<typeof toolCallSchema>;

export const toolCallResultSchema = z.object({
    role: z.literal("tool"),
    tool_call_id: z.string().optional(),
    name: z.string(),
    content: z.json(),
});

export type ToolCallResult = z.infer<typeof toolCallResultSchema>;

export const completionResultSchema = z.object({
    role: z.literal("assistant"),
    content: z.string(),
    tool_calls: z.array(toolCallSchema).optional(),
    usage: z.object({ prompt_tokens: z.number() }).optional(),
});

export type CompletionResult = z.infer<typeof completionResultSchema>;

/** One part of a multimodal (user) message: text or an image (http(s) URL or `data:` URI). */
export const contentPartSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("image"), url: z.string() }),
]);

export type ContentPart = z.infer<typeof contentPartSchema>;

/** Message content: a list of content parts (a plain text message is a single text part). */
export const contentSchema = z.array(contentPartSchema);

export type Content = z.infer<typeof contentSchema>;

export const historyEntrySchema = z.discriminatedUnion("role", [
    z.object({ role: z.literal("system"), content: contentSchema }),
    z.object({ role: z.literal("user"), content: contentSchema }),
    toolCallResultSchema,
    completionResultSchema,
]);

export type HistoryEntry = z.infer<typeof historyEntrySchema>;

export const historySchema = z.array(historyEntrySchema);

export type History = z.infer<typeof historySchema>;

export type ConversationCommandMessages = Message & (
  { type: "conversation.append", payload: Array<HistoryEntry> } |
    { type: "conversation.replace", payload: History} |
    { type: "conversation.request" }
);

export type ConversationOutputMessages = Message & (
    { type: "conversation.updated", payload: History}
);

function updated(nodeId: string, state: History): ConversationOutputMessages {
    return {
        id: newId(),
        from: nodeId,
        type: "conversation.updated",
        to: "broadcast",
        payload: state,
    };
}

export class Conversation implements NodeDefinition<History, {}> {
    name: string = "conversation";
    configSchema = z.object();
    stateSchema = historySchema;

    initialize(config: {}): History {
        return [];
    }

    async step(
        config: {},
        nodeId: string,
        state: History,
        message: ConversationCommandMessages | Message,
    ): Promise<StepOutput<History>> {
        if (message.type.startsWith("tool_call_result:")) {
            const entry: HistoryEntry = toolCallResultSchema.parse({
                role: "tool",
                name: message.type.slice("tool_call_result:".length),
                content: message.payload,
                tool_call_id: message.responseTo
            });
            const next: History = [...state, entry];
            return { state: next, sendMessages: [updated(nodeId, next)] };
        }
        switch (message.type) {
            case "conversation.append": {
                const next: History = [
                    ...state,
                    ...(message.payload as Array<HistoryEntry>).map(it => historyEntrySchema.parse(it)),
                ];
                return { state: next, sendMessages: [updated(nodeId, next)] };
            }
            case "conversation.replace": {
                const next: History = historySchema.parse(message.payload);
                return { state: next, sendMessages: [updated(nodeId, next)] };
            }
            case "conversation.request": {
                return { state, sendMessages: [updated(nodeId, state)] };
            }
            default: {
                return { state, sendMessages: [] };
            }
        }
    }
}
