import test from "node:test";
import assert from "node:assert/strict";
import { selectToolTab, closeToolTab, emptySessionEntry } from "../src/tile-layout-store.mjs";
import { askSideQuestion } from "../src/side-chat-controls.mjs";
import { sideChatStore } from "../src/side-chat-store.mjs";

test("two side chat tabs keep separate histories and address the real parent session", async () => {
  const requests = [];
  const rpc = async (_, params) => {
    requests.push(params);
    return {text:"Reply " + params.question};
  };
  for (const [tab, question] of [["sideChat","first"],["sideChat-2","second"],["sideChat","again"]]) {
    await askSideQuestion({threadId:"parent:"+tab, parentId:"parent", question, rpc});
  }
  assert.ok(requests.every(request => request.threadId === "parent"));
  assert.equal(requests[1].history.length, 0);
  assert.deepEqual(requests[2].history, [{question:"first",answer:"Reply first"}]);
  assert.equal(sideChatStore.get("parent:sideChat-2").messages.length, 2);
});
test("switching back to Files preserves side chats and closing one leaves the other", () => {
  const entry = emptySessionEntry();
  for (const kind of ["sideChat","sideChat-2","files","sideChat"]) Object.assign(entry, selectToolTab(entry,kind));
  assert.deepEqual(entry.toolTabs, ["sideChat","sideChat-2"]);
  assert.deepEqual(closeToolTab(entry,"sideChat"), {activeTool:"sideChat-2",toolTabs:["sideChat-2"]});
});
