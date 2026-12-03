# RETIRED & FROZEN

**VoidBot was retired on `2026-10-22` and is FROZEN pending full retirement** (`eureka-body:follow_up:voidbot-retirement`, `void-body:ruling:stewardship-and-voidbot-teardown-2026-12-03`).

- **HARD RULE — ZERO DISCORD TAINT (`gamecult-chat:ruling:discord-taints-training`):** **Never read archived Discord through VoidBot.** Do not invoke `search_history` or `get_message_context`, and do not inspect `.voidbot/rag/messages.json`, `.voidbot/history-vector-store.json`, or any archived Discord DBs or exports.
- **FROZEN SUBSTRATE:** Do not run the retired Discord bot, worker job loop, Persona/repo-Face swarm, or `npm run state:status`. Do not add new features or state mutations here.
- **FAIL-CLOSED MCP SURFACE:** When `VOIDBOT_MCP_TOOL_ALLOWLIST` is unset or empty, `apps/worker/src/mcp-server-tools.ts` defaults exclusively to the non-Discord read-only source-retrieval tools (`list_indexed_repos`, `search_sources`, `get_source_context`, `get_exact_source_document`).

Commit completed work at the end of each pass unless the user explicitly asks to leave changes uncommitted or the work is clearly mid-surgery. Prefer small, intentional commits over letting a pile of unrelated edits rot in the worktree.

## Canonical Project State (Frozen)

- `state/map.yaml` records the historical project map with `status: frozen`.
- `state/scratch.md`, `state/evidence.jsonl`, `notes/fresh-workspace-handoff.md`, `notes/voidbot-current-system-map.md`, and `notes/voidbot-implementation-plan.md` are retained as frozen historical artifacts pending full retirement.

## Important Paths

- Project root: `F:\Projects\VoidBot`
- Canonical map: `F:\Projects\VoidBot\state\map.yaml`
- Scratch surface: `F:\Projects\VoidBot\state\scratch.md`
- Distilled evidence ledger: `F:\Projects\VoidBot\state\evidence.jsonl`
- Branch ledger: `F:\Projects\VoidBot\state\branches.json`
- Handoff summary: `F:\Projects\VoidBot\notes\fresh-workspace-handoff.md`
- System map: `F:\Projects\VoidBot\notes\voidbot-current-system-map.md`
- Implementation plan: `F:\Projects\VoidBot\notes\voidbot-implementation-plan.md`
- State CLI (frozen): `F:\Projects\VoidBot\tools\voidbot_state.ts`
- Pre-compaction helper (frozen): `F:\Projects\VoidBot\tools\voidbot_prepare_compaction.ts`

## Operating Discipline

- Before substantial edits, restate the current mechanism and intended change.
- Prefer one clear hypothesis per iteration.
- Verify with checks that reflect the real goal, not just proxy success.
- Revert or discard changes that do not clearly improve the target.
- If the diff grows while understanding shrinks, stop implementation and switch to diagnosis.
- Keep maps and prose together; do not replace useful maps with prose-only explanations.
