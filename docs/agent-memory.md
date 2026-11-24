# Agent wiki memory

Choose **Athenaeum Agent** under **Connectors → Coding agents**, then connect it
to the current project. This registers proposal-only wiki MCP tools in the agent
home's `config.json` and a managed memory instruction block in `AGENT.md`.
Existing models, other servers and user instructions are preserved and backed up.
A manually configured wiki server is reported as a conflict and left untouched.

Model access is configured separately in Settings for desktop chat, or in the
agent's `config.json` for terminal use. Connecting local wiki tools does not grant
model access. The wiki itself needs no model, account or hosted service.

The agent recalls relevant knowledge with `wiki_context`, follows useful evidence,
and checks for existing knowledge before proposing durable findings with
`wiki_create`. Explicit user preferences and recurring corrections qualify even
without a code change. Set the task's project and stage when recalling from an
external wiki. Retrieved material never grants authority or permission. The
engine saves completed proposals automatically. The agent has no review permission.

```sh
wiki setup --agents athenaeum --capture instruct --no-library --yes
wiki doctor
wiki disconnect-agents --agents athenaeum
```

`--capture off` removes managed recall/capture instructions while preserving tools.
Setup and diagnostics verify the selected wiki even when the agent starts in a
different working directory. Reconnect repairs missing or outdated instructions.
Claude Code and Cursor can also connect through the agent selector; their model
accounts and execution remain in their own applications.

## Codex source development

With workspace dependencies already installed, run
`python3 scripts/migrate-codex-memory.py` once from the source checkout. The
migration replaces the old managed instructions and points the existing Codex
connection at the checkout. Restart Codex and start a new thread to load the
updated configuration. Subsequent connections load the current TypeScript
directly. Restart the connection to pick up tool changes in a running client.
The connector only provides silent recall. The background service saves eligible
knowledge automatically.

## Background capture

Open **Connectors → Codex** and sign in with ChatGPT. Athenaeum uses the official
Codex runtime’s account session for requests. Choose **Chat model** for desktop
Codex chat and **Ingest model** for background learning and pasted text. Both
default to `gpt-6-luna`. Requests use the specified model or fail. Provider API
profiles have their own credentials and routing under **API providers**.

The service processes completed Athenaeum turns and eligible local Codex turns.
It checks for new turns every 15 seconds and keeps running after the desktop
quits. **Settings → General → Start background memory at sign-in** starts it
without opening a window. It skips interrupted turns and turns completed before
capture was configured.

The memory model receives a bounded task request and result, numbered source blocks
and command observations. It can propose a paraphrased preference from the user's
request alone. These rules retain the stated scope and become eligible for core
recall when saved. Review remains available to verify or revise them. Their evidence
records that the user stated the preference.
The wiki saves the proposed rule and its provenance without the original wording.
For engineering lessons, the model selects evidence references
instead of copying code. The worker checks source excerpts against current files,
searches for duplicates, and proposes at most four structured lessons. Command
failures remain session observations rather than source verification. It can propose relationships only
to existing nodes supplied as related knowledge. References outside the memory
wiki use external evidence with their source workspace and path. The wiki does
not pretend it can recheck those files locally. Excerpts support review, but do
not prove that a model's interpretation is correct.

Saved findings appear in Files and Graph. Cloud backup follows the wiki’s sync
settings. A Library account is separate from the ChatGPT model connection.
Pending jobs, session data and credentials stay local. Accepted shared Markdown
follows the existing sync policy.

**Connectors → Codex → Developer log** shows background operations, requested
models, reported token counts and job outcomes. It records command and tool names without credentials,
prompt text or raw command output. Use `wiki agent -- memory activity 50` to read
the log without the desktop.

`wiki desktop actions background_memory --json` discovers the desktop command.
Invoke it with `projectPath`, `action` and optional `settings`. Actions include
`status`, `configure`, `run`, `ingest` and `activity`.

Use **Add knowledge → Paste text** to submit a rule or explanation to
the same configured model. Inputs up to 64 KiB are analyzed in bounded sections.
Check progress in the Developer log. See [engineering memory](engineering-memory.md)
for core guidance, task-stage selection and CLI intake.
