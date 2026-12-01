// todo: cleanup
import { newId, type Message, type NodeDefinition } from "@arbetslag/kernel";
import OpenAI from "openai";
import type {
  ChatCompletionContentPart,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { z } from "zod";
import type { StepOutput } from "../../kernel/src/nodeDefinition";
import {
  completionResultSchema,
  historySchema,
  type CompletionResult,
  type Content,
  type History,
  type ToolCall,
} from "./conversation";
import { normalizeToolCallIds } from "./history";

export const toolDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  parameters: z.json(),
});

export type ToolDefinition = z.infer<typeof toolDefinitionSchema>;

export const configSchema = z.object({
  apiKey: z.string().optional(),
  baseURL: z.string().optional(),
  model: z.string().min(1),
  temperature: z.number().optional(),
  maxCompletionTokens: z.number().optional(),
  tools: z.array(toolDefinitionSchema).optional(),
});

export type OpenAIConfig = z.infer<typeof configSchema>;

function textOf(content: Content): string {
  return content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
}

function contentToOpenAI(
  content: Content,
): string | Array<ChatCompletionContentPart> {
  if (content.every((part) => part.type === "text")) {
    return textOf(content);
  }
  return content.map((part): ChatCompletionContentPart =>
    part.type === "text"
      ? { type: "text", text: part.text }
      : { type: "image_url", image_url: { url: part.url } },
  );
}

function stringifyToolResult(content: Content | unknown): string {
  return typeof content === "string" ? content : JSON.stringify(content);
}

function toOpenAIMessages(history: History): Array<ChatCompletionMessageParam> {
  return normalizeToolCallIds(history).map(
    (entry): ChatCompletionMessageParam => {
      switch (entry.role) {
        case "system": {
          return { role: "system", content: textOf(entry.content) };
        }
        case "user": {
          return { role: "user", content: contentToOpenAI(entry.content) };
        }
        case "tool": {
          return {
            role: "tool",
            tool_call_id: entry.tool_call_id ?? "",
            content: stringifyToolResult(entry.content),
          };
        }
        case "assistant": {
          return {
            role: "assistant",
            content: entry.content,
            ...(entry.tool_calls === undefined
              ? {}
              : {
                  tool_calls: entry.tool_calls.flatMap((call) =>
                    call.id === undefined
                      ? []
                      : [
                          {
                            id: call.id,
                            type: "function" as const,
                            function: {
                              name: call.tool_name,
                              arguments: JSON.stringify(call.arguments),
                            },
                          },
                        ],
                  ),
                }),
          };
        }
      }
    },
  );
}

function toOpenAITools(
  config: OpenAIConfig,
): Array<ChatCompletionTool> | undefined {
  return config.tools?.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters as Record<string, unknown>,
    },
  }));
}

function parseArguments(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return { raw };
  }
}

export class OpenAICompletion implements NodeDefinition<{}, OpenAIConfig> {
  name: string = "llm.openai";
  configSchema = configSchema;
  stateSchema = z.object();
  initialize(config: OpenAIConfig): {} {
    return {};
  }

  async step(
    config: OpenAIConfig,
    nodeId: string,
    state: {},
    message: Message,
  ): Promise<StepOutput<{}>> {
    switch (message.type) {
      // `complete` 由 dispatcher 派发，payload 就是要补全的对话历史
      case "complete": {
        const history = historySchema.safeParse(message.payload);
        if (!history.success) {
          return { state, sendMessages: [] };
        }

        const client = new OpenAI({
          apiKey: config.apiKey,
          baseURL: config.baseURL,
        });
        const tools = toOpenAITools(config);
        const completion = await client.chat.completions.create({
          model: config.model,
          messages: toOpenAIMessages(history.data),
          ...(tools === undefined ? {} : { tools }),
          ...(config.temperature === undefined
            ? {}
            : { temperature: config.temperature }),
          ...(config.maxCompletionTokens === undefined
            ? {}
            : { max_completion_tokens: config.maxCompletionTokens }),
        });

        const choice = completion.choices[0];
        if (choice === undefined) {
          return { state, sendMessages: [] };
        }

        const toolCalls: Array<ToolCall> = (
          choice.message.tool_calls ?? []
        ).flatMap((call) =>
          call.type === "function"
            ? [
                {
                  id: call.id,
                  tool_name: call.function.name,
                  arguments: parseArguments(call.function.arguments),
                },
              ]
            : [],
        );
        const result: CompletionResult = completionResultSchema.parse({
          role: "assistant",
          content: choice.message.content ?? "",
          ...(toolCalls.length === 0 ? {} : { tool_calls: toolCalls }),
          ...(completion.usage === undefined || completion.usage === null
            ? {}
            : { usage: { prompt_tokens: completion.usage.prompt_tokens } }),
        });

        return {
          state,
          sendMessages: [
            {
              id: newId(),
              from: nodeId,
              to: "broadcast",
              // 自己的补全事件，不直接写对话
              type: "completed",
              payload: [result],
            },
          ],
        };
      }
      default: {
        return { state, sendMessages: [] };
      }
    }
  }
}
