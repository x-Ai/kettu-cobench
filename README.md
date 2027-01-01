# CoBench · 共作台

Multi-Bot project collaboration workbench for [Kettu](https://www.kettu.sh) — bring Bots on this and paired computers into a shared project workspace. ([简体中文](./README.zh-CN.md))

![CoBench group chat, model usage and composer controls](./.kettu/screenshots/01-workbench-light.png)

[Live tools](./.kettu/screenshots/02-live-groups-dark.png) · [Files and artifacts](./.kettu/screenshots/03-attachments-light.png) · [Usage details](./.kettu/screenshots/04-usage-dark.png) · [Group settings and models](./.kettu/screenshots/05-members-models-dark.png)

## What it does

- **Workspace binding**: Bind a Kettu project or local directory per group (with optional per-member overrides) so local Bots work directly in the target repository.
- **Role routing & shared memory**: Assign each Bot a role and handle, keep shared group memory, and dispatch via `@handle`, `@all`, automatic role matching, or a default assignee.
- **Work mode with tools, skills & MCP**: Run local Bots via Kettu sessions to read files, run tools, and use installed skills and enabled MCP servers, or switch to read-only discuss mode.
- **Per-Bot models**: Override `model`, `agent`, and `effort` per member in a group without changing global Bot profiles.
- **Cross-host collaboration**: Access groups across paired computers under the same Kettu account, share Bots selectively, and allow personal chats to query teammates via `group_help`.

## Install & Usage

### Install

| Source | Steps |
| :----- | :---- |
| **Kettu Marketplace** | Open **Marketplace**, search **CoBench**, and install. |
| **GitHub** | Open **Marketplace › Add › GitHub** and enter `https://github.com/x-Ai/kettu-cobench`. |
| **Local folder** | Clone this repo, then open **Marketplace › Installed › Add Folder**. |

> Requires Kettu ≥ 0.1.108. For cross-host collaboration, install the same version from the same source on each paired computer.

### Usage

1. Open **CoBench** in the sidebar and click **+**, or right-click a project and choose **Open in CoBench**.
2. Add Bots, bind a project directory, and configure roles, handles, and optional model overrides under **Members**.
3. Use `@handle` or `@all` to address Bots, or post directly to use the group's routing rule.
4. Change **Execution mode** and **Reply rules** below the message box. Both sync with group settings. Change execution mode on the computer that owns the group. Round limits, message limits and the turn timeout stay under **Members › Group settings**.
5. Control cross-host group visibility and Bot sharing under **Sharing**.
6. Choose **More › Create session draft** to review and edit the speaker names and messages displayed in this group. On Kettu ≥ 0.1.111, **Open draft** prefills a new session without sending anything. If you already have a draft, Kettu lets you append, replace or cancel. On older versions use **Copy** and paste manually. Drafts from paired groups open locally.

Hover over either edge of the messages and drag to resize both the conversation and the composer. Drag the top edge of the composer to adjust its height. Double-click a handle or press Home to restore standard width or automatic height. You can also Tab to a handle and use the arrow keys, holding Shift for larger steps. CoBench saves these sizes locally across groups.

In a local group, use **+** to choose project files, photos or folders, paste a path, reference a Kettu artifact or insert a command. Press `⌘U` or `Ctrl+U` for files, type `@` for members and files, or type `/` for commands. The whole group sees paths, artifact links and command text when you send. CoBench does not upload files or expand commands. Recipients need access to the referenced items. Browser capture is disabled because groups have no associated browser tab.

The model appears beside the Bot's name. Hover over output speed to see recent requests and time to first token, or over usage for context, cache hits and quota details. Move into the panel to interact with it. It closes when the pointer leaves both areas. Keyboard and touch activation also work.

Hosts with the APIs in [Kettu PR #14987](https://github.com/KettuAI/Kettu/pull/14987) follow the current window's model line, indicators, token unit and quota display settings. Thought and tool sections follow Kettu's expansion defaults, including failed tools only and the expansion depth. Manual toggles survive ordinary progress updates. Kettu 0.2.4 starts these sections collapsed, uses the default layout and shows available turn totals and cached quota. CoBench does not estimate missing readings for older replies.

Live calls appear between the local Bot's name and its tool history. **Go to take over** opens the original session, where Kettu handles control. Each entry disappears when the call ends. Session identifiers, usage snapshots and live activity stay on the local computer.

## Permissions

| Permission | Purpose |
| :--------- | :------ |
| `bots.manage` | List Bots (`list_bots`), hand off local tasks and read-only shared tasks (`handoff_to_bot`), and read results (`read_bot_work`). Never edits global Bot profiles. |
| `remote.hosts`, `remote.stream` | List paired hosts and sync shared members, jobs, replies, group lists, messages, and actions. |
| `models.ask` | Pick matching members by role via Kettu's lightweight model when unmentioned. |
| `background` | Advance rounds, poll replies, renew remote job TTLs, and clean up expired tickets. |
| `tools` | Register `group_help` so authorized Bots can ask group teammates from personal chats. |
| `workspace.read`, `projects.paths`, `projects.add` | List projects, agents, MCP servers, artifacts and commands, resolve project paths and register a directory as a Kettu project. |
| `files.read` | The picker calls `files.list` for names and paths in the selected project folder. It does not read file contents. |
| `usage.read` | Read cached plan limits and turn totals, plus context, cache and speed readings on hosts with the session usage API. Usage snapshots are saved with local Bot replies. |
| `providers.read` | Read enabled providers and model catalogs for per-member model selection. |
| `sessions.summary`, `sessions.start`, `sessions.control`, `sessions.content` | Run/reuse local sessions in the bound directory, switch models/agents, read replies and tool summaries, and stop turns. If session access is unavailable before submission, CoBench can use `handoff_to_bot`. A submitted task is never replayed to recover a missing reply. |

## Session behavior and upgrades

- A local session with no assigned directory uses a scratch folder. A missing directory can trigger one scratch retry after an explicit rejection. Access denials never trigger that retry. The host determines the effective permission mode. Review held messages and permission requests in Kettu.
- Pauses, quota waits and approvals count toward the configured turn timeout. Set it to 0 for unlimited waiting. A timeout without a confirmed stop can leave work running.
- Local history can include tool inputs and outputs. CoBench shares only a verified reply and tool names and statuses. Check the original session if a message joined someone else's turn or a turn with tools can no longer be matched to the latest reply.
- After a queued message disappears, CoBench allows 10 seconds for history to sync. If it still cannot identify a separate turn, it reports the uncertainty and moves on, even with the timeout set to 0. Stopping a queued message withdraws only that message. If ownership is unclear or other messages are queued, the group stops waiting and leaves the session alone.
- CoBench adds a turn identifier to local session prompts. Keep it when sending a held message. Finish pending turns before upgrading or rolling back. If a previous version left a submission without a verifiable turn, check the session before sending again. Existing group data requires no conversion.
- The page waits up to 30 seconds for confirmation. Check the group before retrying. Retrying a message keeps its original ID. If a peer is busy, only group and Bot discovery retry once automatically. Saves and sends require an explicit retry.
- A large group can trigger a smaller view that omits photos, tool details, some choices or older messages. Saved history stays intact. If a change exceeds the storage limit, remove unused photos or history and try again.

## Development tests

Use Node.js 22 or later from the repository root. The first run for each release fetches the official [Kettu test harness](https://github.com/KettuAI/Kettu/tree/v0.2.3/packages/plugin-api) and tool table from GitHub. `testing/sdk.js` pins each commit and checks Git blob IDs before loading the cache under `node_modules/.cobench/`. The cache is for development only.

```sh
npm test
KETTU_VERSION=v0.1.108 npm test
```

For type checks, run `npm ci` followed by `npm run typecheck`. The checks fetch pinned v0.2.3 SDK declarations, check the host and browser JavaScript separately and strictly compile avatar, message and page command examples in `testing/contracts.ts`. TypeScript is a development dependency. The plugin and the test commands above run without it.

The default is v0.2.3. These tests simulate session and paired-host behavior. Check real permissions, upgrades and paired devices in Kettu before release.

## Acknowledgements

The composer reuses styles from `chat-composer.tsx` and `styles/affect/composer.css` in [Kettu v0.2.1](https://github.com/KettuAI/Kettu/tree/v0.2.1/src/renderer/src), with the add menu and artifact references adapted to the plugin API. © 2026 Amigoer, AGPL-3.0-only.

The resize grips reuse sizing, live preview functions and CSS from [Kettu v0.2.4](https://github.com/KettuAI/Kettu/tree/v0.2.4/src/renderer/src), with event handling and storage adapted for custom views. © 2026 Amigoer, AGPL-3.0-only.

This project is built on [Yuqiao-Wang/kettu-bot-groups](https://github.com/Yuqiao-Wang/kettu-bot-groups) `v0.4.3`. Although substantial modifications and extensions have been made here, sincere thanks go to the original author for creating the foundation.
