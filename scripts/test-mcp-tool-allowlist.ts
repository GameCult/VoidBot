import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  FileSourceDocumentArchiveRepository,
  SourceDocumentIngester,
} from "@voidbot/rag";

import { type VoidbotMcpContext } from "../apps/worker/src/mcp-server-context";
import { createVoidbotMcpServer } from "../apps/worker/src/mcp-server-factory";
import { DEFAULT_MCP_TOOL_ALLOWLIST } from "../apps/worker/src/mcp-server-tools";

const EXPECTED_DEFAULT_TOOLS = [
  "get_exact_source_document",
  "get_source_context",
  "list_indexed_repos",
  "search_sources",
].sort();

const BLOCKED_TOOL_CALLS: Array<{ name: string; arguments: Record<string, unknown> }> = [
  {
    name: "post_discord_message",
    arguments: { channelId: "123", content: "should be refused" },
  },
  {
    name: "post_repo_identity_message",
    arguments: { identity: "nibu", channelId: "123", content: "should be refused" },
  },
  {
    name: "notify_owner",
    arguments: { message: "should be refused" },
  },
  {
    name: "apply_repo_face_state_operation",
    arguments: { identity: "nibu", operation: { type: "noop" } },
  },
  {
    name: "create_shared_document",
    arguments: { documentId: "doc", title: "Doc", body: "Body" },
  },
  {
    name: "update_shared_document",
    arguments: { documentId: "doc", title: "Doc", body: "Body", expectedVersion: 1 },
  },
  {
    name: "invoke_odin_interface_command",
    arguments: { providerId: "voidbot.swarm", command: "set_heat" },
  },
  {
    name: "search_history",
    arguments: { query: "discord taint check" },
  },
  {
    name: "get_message_context",
    arguments: { messageId: "999" },
  },
];

async function withConnectedClient(
  context: VoidbotMcpContext,
  run: (client: Client) => Promise<void>,
): Promise<void> {
  const server = createVoidbotMcpServer(context);
  const client = new Client({ name: "mcp-allowlist-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    await run(client);
  } finally {
    await client.close();
    await server.close();
  }
}

async function assertToolRefused(
  client: Client,
  toolCall: { name: string; arguments: Record<string, unknown> },
): Promise<void> {
  let outcome: "threw" | "error_result" | "succeeded" = "succeeded";
  try {
    const result = await client.callTool(toolCall);
    if (result.isError) {
      outcome = "error_result";
    }
  } catch {
    outcome = "threw";
  }
  assert.notEqual(
    outcome,
    "succeeded",
    `Expected unallowed MCP tool "${toolCall.name}" to be refused, but callTool succeeded.`,
  );
}

async function assertNoDiscordHistoryResources(
  client: Client,
  label: string,
): Promise<void> {
  const templates = await client.listResourceTemplates();
  const uris = templates.resourceTemplates.map((template) => template.uriTemplate);
  const historyTemplates = uris.filter((uri) => uri.startsWith("voidbot://history/"));
  assert.deepEqual(
    historyTemplates,
    [],
    `[${label}] Expected zero voidbot://history/* resource templates, got: ${historyTemplates.join(", ")}`,
  );

  await assert.rejects(
    () => client.readResource({ uri: "voidbot://history/context/synthetic-msg-1" }),
    (error) => error instanceof Error,
    `[${label}] Expected voidbot://history/context/synthetic-msg-1 readResource to fail`,
  );

  const guide = await client.readResource({ uri: "voidbot://retrieval/guide" });
  const guideText = guide.contents
    .map((entry) => ("text" in entry && typeof entry.text === "string" ? entry.text : ""))
    .join("\n");
  assert.ok(
    !guideText.includes("voidbot://history/"),
    `[${label}] Expected voidbot://retrieval/guide not to advertise voidbot://history/* templates`,
  );
}

async function assertDefaultFailClosedBehavior(
  context: VoidbotMcpContext,
  label: string,
): Promise<void> {
  await withConnectedClient(context, async (client) => {
    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name).sort();
    assert.deepEqual(
      names,
      EXPECTED_DEFAULT_TOOLS,
      `[${label}] Expected only non-Discord read-only source tools, got: ${names.join(", ")}`,
    );

    const exact = await client.callTool({
      name: "get_exact_source_document",
      arguments: { sourceId: "ExampleRepo:README.md" },
    });
    assert.equal(exact.isError, undefined, `[${label}] Allowed source tool should succeed`);
    assert.equal(
      (exact.structuredContent as Record<string, unknown> | undefined)?.content,
      "Read-only source witness.",
    );

    for (const blocked of BLOCKED_TOOL_CALLS) {
      await assertToolRefused(client, blocked);
    }

    await assertNoDiscordHistoryResources(client, label);
  });
}

async function main(): Promise<void> {
  const originalAllowlist = process.env.VOIDBOT_MCP_TOOL_ALLOWLIST;
  const originalAllowDiscordHistory = process.env.VOIDBOT_ALLOW_DISCORD_HISTORY;
  const root = await mkdtemp(join(tmpdir(), "voidbot-mcp-allowlist-test-"));

  try {
    assert.deepEqual(
      [...DEFAULT_MCP_TOOL_ALLOWLIST].sort(),
      EXPECTED_DEFAULT_TOOLS,
      "DEFAULT_MCP_TOOL_ALLOWLIST must match expected non-Discord read-only source tools",
    );

    const sources = new FileSourceDocumentArchiveRepository(join(root, "sources.json"));
    await sources.syncRepoDocuments("ExampleRepo", [
      {
        id: "ExampleRepo:README.md",
        repoName: "ExampleRepo",
        path: "README.md",
        content: "Read-only source witness.",
        language: "markdown",
        title: "Example README",
      },
    ]);

    const context = {
      sourceArchiveRepository: sources,
      sourceDocumentIngester: new SourceDocumentIngester(),
    } as VoidbotMcpContext;

    delete process.env.VOIDBOT_ALLOW_DISCORD_HISTORY;
    delete process.env.VOIDBOT_MCP_TOOL_ALLOWLIST;
    await assertDefaultFailClosedBehavior(context, "unset");

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = "";
    await assertDefaultFailClosedBehavior(context, "empty");

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = "   ";
    await assertDefaultFailClosedBehavior(context, "whitespace");

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = ",";
    await withConnectedClient(context, async (client) => {
      assert.equal(
        client.getServerCapabilities()?.tools,
        undefined,
        "[comma-only] Expected no tools capability to be advertised",
      );
      await assert.rejects(
        () => client.listTools(),
        /Method not found|-32601/,
        "[comma-only] Expected listTools to fail closed when zero tools are registered",
      );
      await assertToolRefused(client, {
        name: "get_exact_source_document",
        arguments: { sourceId: "ExampleRepo:README.md" },
      });
      await assertNoDiscordHistoryResources(client, "comma-only");
    });

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = "list_indexed_repos,get_exact_source_document";
    await withConnectedClient(context, async (client) => {
      const listed = await client.listTools();
      assert.deepEqual(
        listed.tools.map((tool) => tool.name).sort(),
        ["get_exact_source_document", "list_indexed_repos"],
        "[explicit] Expected only explicitly allowlisted tools",
      );
      await assertToolRefused(client, {
        name: "search_sources",
        arguments: { query: "witness" },
      });
      await assertNoDiscordHistoryResources(client, "explicit");
    });

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = "search_history,get_message_context";
    delete process.env.VOIDBOT_ALLOW_DISCORD_HISTORY;
    await withConnectedClient(context, async (client) => {
      assert.equal(
        client.getServerCapabilities()?.tools,
        undefined,
        "[discord-allowlist-without-opt-in] Expected zero tools capability without VOIDBOT_ALLOW_DISCORD_HISTORY=1",
      );
      await assert.rejects(
        () => client.listTools(),
        /Method not found|-32601/,
        "[discord-allowlist-without-opt-in] Expected listTools to fail closed with zero tools",
      );
      await assertToolRefused(client, { name: "search_history", arguments: { query: "test" } });
      await assertToolRefused(client, { name: "get_message_context", arguments: { messageId: "1" } });
    });

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST =
      "search_history,get_message_context,list_indexed_repos";
    process.env.VOIDBOT_ALLOW_DISCORD_HISTORY = "0";
    await withConnectedClient(context, async (client) => {
      const listed = await client.listTools();
      assert.deepEqual(
        listed.tools.map((tool) => tool.name),
        ["list_indexed_repos"],
        "[discord-allowlist-opt-in-0] Expected Discord tools stripped while preserving source tool",
      );
      await assertToolRefused(client, { name: "search_history", arguments: { query: "test" } });
      await assertToolRefused(client, { name: "get_message_context", arguments: { messageId: "1" } });
    });

    delete process.env.VOIDBOT_MCP_TOOL_ALLOWLIST;
    process.env.VOIDBOT_ALLOW_DISCORD_HISTORY = "1";
    await assertDefaultFailClosedBehavior(context, "opt-in-alone-still-default");

    process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = "search_history,get_message_context";
    process.env.VOIDBOT_ALLOW_DISCORD_HISTORY = "1";
    await withConnectedClient(context, async (client) => {
      const listed = await client.listTools();
      assert.deepEqual(
        listed.tools.map((tool) => tool.name).sort(),
        ["get_message_context", "search_history"],
        "[double-opt-in] Expected explicitly allowlisted Discord tools when VOIDBOT_ALLOW_DISCORD_HISTORY=1",
      );
      await assertToolRefused(client, {
        name: "post_discord_message",
        arguments: { channelId: "123", content: "blocked" },
      });
      await assertToolRefused(client, {
        name: "search_sources",
        arguments: { query: "not allowlisted" },
      });
    });

    console.log(
      "MCP tool allowlist and resource fail-closed behavioral tests passed (9 scenarios).",
    );
  } finally {
    if (originalAllowlist === undefined) {
      delete process.env.VOIDBOT_MCP_TOOL_ALLOWLIST;
    } else {
      process.env.VOIDBOT_MCP_TOOL_ALLOWLIST = originalAllowlist;
    }
    if (originalAllowDiscordHistory === undefined) {
      delete process.env.VOIDBOT_ALLOW_DISCORD_HISTORY;
    } else {
      process.env.VOIDBOT_ALLOW_DISCORD_HISTORY = originalAllowDiscordHistory;
    }
    await rm(root, { recursive: true, force: true });
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
