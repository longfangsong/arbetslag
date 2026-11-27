import { newId, type Message, type NodeDefinition } from "@arbetslag/kernel";
import { z } from "zod";
import type { StepOutput } from "../../kernel/src/nodeDefinition";

export class GetTime implements NodeDefinition<{}, {}> {
  name: string = "tool:get_time";
  configSchema = z.object();
  stateSchema = z.object();
  initialize(config: {}): {} {
    return {};
  }

  async step(
    config: {},
    nodeId: string,
    state: {},
    message: Message,
  ): Promise<StepOutput<{}>> {
    if (message.type === "tool_call:get_time") {
      return {
        state: {},
        sendMessages: [
          {
            id: newId(),
            from: nodeId,
            to: "broadcast",

            responseTo: message.id,
            type: "tool_call_result:get_time",
            payload: new Date().toString()
          },
        ],
      };
    }
    return {
      state: {},
      sendMessages: [],
    };
  }
}
