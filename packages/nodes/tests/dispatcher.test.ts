import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Conversation,
  type ConversationCommandMessages,
  DefaultAgentDispatcher,
  GetTime,
  type History,
  type HistoryEntry,
} from "@arbetslag/nodes";

const conversation = new Conversation();
const dispatcher = new DefaultAgentDispatcher();
const tool = new GetTime();

function userMessage(text: string): ConversationCommandMessages {
  return {
    id: "user-1",
    from: "trigger",
    type: "conversation.append",
    payload: [{ role: "user", content: [{ type: "text", text }] }],
  };
}

function assistantMessage(): ConversationCommandMessages {
  const payload: Array<HistoryEntry> = [
    {
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "call_a", tool_name: "get_time", arguments: {} },
        { tool_name: "get_time", arguments: {} },
      ],
    },
  ];
  return { id: "assistant-1", from: "llm", type: "conversation.append", payload };
}

/** 走一步 conversation，再让 dispatcher 看新的 conversation.updated */
async function dispatchOn(state: History, message: ConversationCommandMessages) {
  const conversationOutput = await conversation.step(
    {},
    "conversation",
    state,
    message,
  );
  const updated = conversationOutput.sendMessages[0]!;
  const dispatched = await dispatcher.step({}, "dispatcher", {}, updated);
  return { state: conversationOutput.state, dispatched };
}

test("user content asks the model to complete", async () => {
  const { dispatched } = await dispatchOn([], userMessage("hi"));
  assert.deepEqual(
    dispatched.sendMessages.map((it) => it.type),
    ["complete"],
  );
});

test("pending tool calls are dispatched with the call id as message id", async () => {
  const { state, dispatched } = await dispatchOn([], userMessage("hi"));
  const next = await dispatchOn(state, assistantMessage());
  assert.deepEqual(
    next.dispatched.sendMessages.map((it) => [it.type, it.id]),
    [
      ["tool_call:get_time", "call_a"],
      ["tool_call:get_time", "call_1_1"],
    ],
  );
});

test("the model completes once every tool call is answered", async () => {
  const { state } = await dispatchOn([], userMessage("hi"));
  const { state: withCalls, dispatched } = await dispatchOn(state, assistantMessage());

  let history = withCalls;
  for (const call of dispatched.sendMessages) {
    const toolOutput = await tool.step({}, "tool", {}, call);
    const toolResult = toolOutput.sendMessages[0] as ConversationCommandMessages;
    const result = await dispatchOn(history, toolResult);
    history = result.state;
    if (call === dispatched.sendMessages.at(-1)) {
      assert.deepEqual(
        result.dispatched.sendMessages.map((it) => it.type),
        ["complete"],
      );
    } else {
      assert.deepEqual(result.dispatched.sendMessages, []);
    }
  }
});

test("completed results are appended to the conversation", async () => {
  const dispatched = await dispatcher.step({}, "dispatcher", {}, {
    id: "llm-1",
    from: "llm",
    type: "completed",
    payload: [{ role: "assistant", content: "done" }],
  });
  assert.equal(dispatched.sendMessages[0]?.type, "conversation.append");
});

test("a trailing assistant text does not re-trigger the model", async () => {
  const { state } = await dispatchOn([], userMessage("hi"));
  const next = await dispatchOn(state, {
    id: "llm-1",
    from: "llm",
    type: "conversation.append",
    payload: [{ role: "assistant", content: "done" }],
  });
  assert.deepEqual(next.dispatched.sendMessages, []);
});
