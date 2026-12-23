import assert from "node:assert/strict";
import { buildTasksFromInput, callUpstreamTool } from "../src/main.js";

const tasks = buildTasksFromInput({
  tool: "multichain_gas",
});
assert.equal(tasks.length, 1);
assert.equal(tasks[0].tool, "multichain_gas");

const live = await callUpstreamTool("multichain_gas", {});
assert.ok(live && typeof live === "object", "Expected live JSON object from /mcp/intel");
assert.ok(live.spotPricesUsd || live.chains, "Expected spotPricesUsd or chains in gas snapshot");
console.log("Smoke test passed against live https://brassperch.com/mcp/intel:", Object.keys(live));
