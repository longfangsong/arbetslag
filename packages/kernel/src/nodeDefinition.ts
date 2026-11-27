import type { JsonValue } from "type-fest";
import z from "zod";
import type { Message } from "./message";

export type StepOutput<State extends JsonValue> = {
    state: State;
    sendMessages: Array<Message>;
};

/// Host 启动时注册每个实现
export interface NodeDefinition<State extends JsonValue, Config extends JsonValue> {
    name: string;
    configSchema: z.ZodType<Config>;
    stateSchema: z.ZodType<State>;

    initialize(config: Config): State;
    step(config: Config, nodeId: string, state: State, message: Message): Promise<StepOutput<State>>;
};

export class Repository {
  private nodes = new Map<string, NodeDefinition<JsonValue, JsonValue>>();
  register(definition: NodeDefinition<JsonValue, JsonValue>): void {
    this.nodes.set(definition.name, definition);
  }
  get(name: string): NodeDefinition<JsonValue, JsonValue> | undefined {
    return this.nodes.get(name);
  }
}
