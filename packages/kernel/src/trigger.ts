import type { JsonValue } from "type-fest";
import type z from "zod";
import type { Context } from ".";
import type { Graph } from "./workflow";

/// Host 启动时注册每个实现
/// 对于不同 Host，外部事件的形状可能不一致，我们只保证同一名字的 TriggerDefinition 输出的 Message 形状一致
export interface Trigger<Config extends JsonValue> {
	name: string;
	configSchema: z.ZodType<Config>;
	// 将 Trigger 和图内的 TriggerSubscription （提供 config）连接起来
	connect(workflow: Graph): void;

	// 开始接收外部事件；已连接的 TriggerSubscription 会收到消息
	start(context: Context): void | Promise<void>;

	// 停止接收外部事件
	stop?(): void | Promise<void>;
}

export class Repository {
  private triggers: Array<Trigger<JsonValue>> = [];
  register(trigger: Trigger<JsonValue>): void {
    this.triggers.push(trigger);
  }
  get(name: string): Trigger<JsonValue> | undefined {
    return this.triggers.find((it) => it.name === name);
  }
  all(): ReadonlyArray<Trigger<JsonValue>> {
    return this.triggers;
  }
}

