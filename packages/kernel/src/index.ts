import type z from "zod";
import type { Repository as NodeDefinitionRepository } from "./nodeDefinition";
import type { Store } from "./store";
import type { Repository as TriggerRepository } from "./trigger";
import { Graph, type schema as graphSchema } from "./workflow";
import type { Message } from "./message";
export type { Store } from "./store";
export { type Trigger, Repository as TriggerRepository } from "./trigger";
export { TriggerSubscription as TriggerConfig } from "./workflow/triggerSubscription";
export type { Message } from "./message";
export { Graph } from "./workflow";
export {
	type NodeDefinition,
	Repository as NodeDefinitionRepository,
} from "./nodeDefinition";
export { newId } from "./utils";

const graphsKey = "graphs";

type SerializedGraph = z.infer<typeof graphSchema>;

export interface Context {
	nodeDefinitionRepository: NodeDefinitionRepository;
	triggerRepository: TriggerRepository;
	store: Store;
}

export async function saveGraph(context: Context, graph: Graph): Promise<void> {
	await context.store.set("graph", graph.id, graph.serialize());
}

/// 把一个外部事件投递进图里，然后持久化图的新形态。
export async function deliver(
	context: Context,
	graph: Graph,
	message: Message,
): Promise<void> {
	await graph.stepUntilIdle(context, message);
	await saveGraph(context, graph);
}

export async function start(context: Context) {
	const graphs = await loadGraphs(context);
	for (const trigger of context.triggerRepository.all()) {
		for (const graph of graphs) {
			trigger.connect(graph);
		}
		await trigger.start(context);
	}
}
async function loadGraphs(context: Context) {
	const serializedGraphs = await context.store.list<z.infer<typeof graphSchema>>("graph");
	return serializedGraphs.map((it) => Graph.deserialize(it));
}

