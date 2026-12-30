# CoBench · 共作台

Multi-Bot project collaboration workbench for [Kettu](https://www.kettu.sh) — bring Bots on this and paired computers into a shared project workspace. ([简体中文](./README.zh-CN.md))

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
4. Set execution mode (`Work` / `Discuss`), round/message limits, and per-turn timeout under **Members › Group settings**.
5. Control cross-host group visibility and Bot sharing under **Sharing**.

## Permissions

| Permission | Purpose |
| :--------- | :------ |
| `bots.manage` | List Bots (`list_bots`), hand off read-only tasks (`handoff_to_bot`), and read results (`read_bot_work`). Never edits global Bot profiles. |
| `remote.hosts`, `remote.stream` | List paired hosts and sync shared members, jobs, replies, group lists, messages, and actions. |
| `models.ask` | Pick matching members by role via Kettu's lightweight model when unmentioned. |
| `background` | Advance rounds, poll replies, renew remote job TTLs, and clean up expired tickets. |
| `tools` | Register `group_help` so authorized Bots can ask group teammates from personal chats. |
| `workspace.read`, `projects.paths`, `projects.add` | Read projects, agents, and MCP lists; resolve project paths; register a directory as a Kettu project. |
| `providers.read` | Read enabled providers and model catalogs for per-member model selection. |
| `sessions.summary`, `sessions.start`, `sessions.control`, `sessions.content` | Run/reuse local sessions in the bound directory, switch models/agents, read replies and tool summaries, and stop turns. Falls back to `handoff_to_bot` if denied. |

## Acknowledgements

This project is built on [Yuqiao-Wang/kettu-bot-groups](https://github.com/Yuqiao-Wang/kettu-bot-groups) `v0.4.3`. Although substantial modifications and extensions have been made here, sincere thanks go to the original author for creating the foundation.
