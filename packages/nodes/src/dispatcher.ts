import { newId, type Message, type NodeDefinition } from "@arbetslag/kernel";
import { z } from "zod";
import type { StepOutput } from "../../kernel/src/nodeDefinition";
import {
  historyEntrySchema,
  historySchema,
  type History,
  type HistoryEntry,
} from "./conversation";
import { pendingToolCalls, shouldComplete } from "./history";

export type DefaultAgentDispatcherInputMessages = Message &
  (
    | { type: "conversation.updated"; payload: History }
    | { type: "completed"; payload: Array<HistoryEntry> }
  );

/**
 * 分发 agent 循环：
 * - `conversation.updated` 里有未回答的 tool call → 派发 `tool_call:<name>`
 * - 该让模型补全了 → 派发 `complete`
 * - 模型补全完（`completed`）→ 把结果追加回对话
 */
export class DefaultAgentDispatcher implements NodeDefinition<{}, {}> {
  name: string = "agent.defaultDispatcher";
  configSchema = z.object();
  stateSchema = z.object();

  initialize(config: {}): {} {
    return {};
  }

  async step(
    config: {},
    nodeId: string,
    state: {},
    message: DefaultAgentDispatcherInputMessages | Message,
  ): Promise<StepOutput<{}>> {
    switch (message.type) {
      case "conversation.updated": {
        const history = historySchema.safeParse(message.payload);
        if (!history.success) {
          return { state, sendMessages: [] };
        }

        const toolCalls = pendingToolCalls(history.data);
        if (toolCalls.length > 0) {
          return {
            state,
            sendMessages: toolCalls.flatMap((call) =>
              call.id === undefined
                ? []
                : [
                    {
                      id: call.id,
                      from: nodeId,
                      to: "broadcast" as const,
                      type: `tool_call:${call.tool_name}`,
                      payload: call.arguments,
                    },
                  ],
            ),
          };
        }

        if (!shouldComplete(history.data)) {
          return { state, sendMessages: [] };
        }
        return {
          state,
          sendMessages: [
            {
              id: newId(),
              from: nodeId,
              to: "broadcast",
              type: "complete",
              payload: history.data,
            },
          ],
        };
      }
      case "completed": {
        const entries = z.array(historyEntrySchema).parse(message.payload);
        return {
          state,
          sendMessages: [
            {
              id: newId(),
              from: nodeId,
              to: "broadcast",
              type: "conversation.append",
              payload: entries,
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
