import {
  NodeDefinitionRepository,
  start,
  TriggerRepository,
  type NodeDefinition,
} from "@arbetslag/kernel";
import {
  Conversation,
  DefaultAgentDispatcher,
  GetTime,
  OpenAICompletion,
} from "@arbetslag/nodes";
import { z } from "zod";
import { SqliteStore } from "./sqliteStore";
import { WebhookTrigger } from "./webhookTrigger";

// 示例节点：收到消息就把收到的次数记到自己的状态里
const echoNode: NodeDefinition<{ count: number }, Record<string, never>> = {
  name: "echo",
  configSchema: z.object({}),
  stateSchema: z.object({ count: z.number() }),
  initialize: () => ({ count: 0 }),
  async step(_config, nodeId: string, state) {
    console.log(`echo: got message, count=${state.count + 1}`);
    return { state: { count: state.count + 1 }, sendMessages: [] };
  },
};

const demoGraph = {
  id: "demo",
  nodes: [
    {
      id: "demo-echo",
      definitionName: echoNode.name,
      config: {},
      state: echoNode.initialize({}),
    },
  ],
  edges: [{ from: "demo-trigger", type: "trigger:webhook", to: ["demo-echo"] }],
  triggers: [
    {
      id: "demo-trigger",
      triggerName: "webhook",
      config: { host: "127.0.0.1", port: 8787, path: "/hook" },
    },
  ],
};

const store = new SqliteStore("data/arbetslag.db");

async function seedDemoGraph() {
  try {
    await store.get("graph", "demo");
  } catch {
    await store.set("graph", "demo", demoGraph);
  }
}

async function main() {
  const nodeDefinitionRepository = new NodeDefinitionRepository();
  nodeDefinitionRepository.register(echoNode);
  nodeDefinitionRepository.register(new Conversation());
  nodeDefinitionRepository.register(new DefaultAgentDispatcher());
  nodeDefinitionRepository.register(new GetTime());
  nodeDefinitionRepository.register(new OpenAICompletion());
  const triggerRepository = new TriggerRepository();
  const webhookTrigger = new WebhookTrigger();
  triggerRepository.register(webhookTrigger);

  await seedDemoGraph();
  await start({
    nodeDefinitionRepository,
    triggerRepository,
    store,
  });
  console.log("listening on http://127.0.0.1:8787/hook");

  const shutdown = async () => {
    await webhookTrigger.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
