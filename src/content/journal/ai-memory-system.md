---
title: Building Memory for My AI Assistant: How Hermes Remembers Across Sessions, Models, and Tools
slug: ai-memory-system
date: 2026-12-04
summary: I built a memory system for my AI assistant out of a SQLite database, a note vault, and a few small files so it can remember across sessions and models.
tags: AI, Memory, Hermes
kind: article
status: published
---

The first sign that my assistant's memory was broken was a database row that measured 507 characters. It should have held a conversation turn. It held a seven-character `[USER]` tag and exactly 500 characters of a question.

I run Hermes on a Mac mini that stays on. Most days it talks to deepseek-v4.1-flash on a $10 a month OpenCode Go plan. Hermes stores each turn in a SQLite memory database called Mnemosyne. When I queried the table, the conversation rows had my side and nothing from the assistant. A long brief I'd sent was remembered as its first paragraph. The summaries were summarizing questions with no answers attached.

That sent me through the whole memory system: what gets assembled before a call, what gets written after it, and what gets thrown away. The model itself doesn't remember anything. It can't. Every request is a fresh API call; the model reads the text Hermes hands it, writes a reply, and the next request starts from text Hermes sends again. A follow-up works because Hermes resends the earlier conversation. None of the memory lives inside the model, so changing models doesn't erase it. The memory work happens in Hermes.

## The model is stateless

Stateless is the technical word for it. Hermes builds a request, sends it, gets a reply, and builds the next request from scratch. The model's weights don't change during the conversation. There's no hidden state carrying your last message forward.

The context window is the only working memory in the loop. It holds a fixed number of tokens, chunks of text smaller than a word, and everything in it competes with the conversation for attention. A new session starts with no conversation history, so whatever the assistant knows has to be assembled before the call.

The system prompt has three layers. The stable layer is SOUL.md, 2,751 characters about who the assistant is and how it should act, plus fixed guidance. The project layer is whatever repo or workspace I'm in. The volatile layer is the skills index, two memory files, a block of recalled memories, and a timestamp. Stable parts change rarely. The volatile layer changes every turn. The conversation history and tool definitions ride alongside it.

When the conversation gets long, Hermes compresses older turns into a summary before sending the next request. That's how it forgets inside a session. Compression starts when the request reaches 12% of the context window for my model family, which is early; I set it low to control cost and I'm going to raise it.

## Three small files that ride along every time

SOUL.md is the job description. MEMORY.md holds facts about my setup: machine names, network layout, conventions, cron behavior. USER.md holds facts about me: school, preferences, the way I like replies. MEMORY.md is 2,194 characters against a 2,200 cap. USER.md is 1,389 against a 1,375 cap, so it's over the line. The cap is a budget the editor warns about, not a hard truncation, and both files are at it.

The cap forces a decision about what belongs in every prompt. These files are pasted into every request, so a sentence added there is paid for on every turn. I can write a new line in seconds; deciding which old line to delete is the work. Project details go in the vault, procedures go in skills, and a story about one debugging session goes in Mnemosyne. The files hold only what applies everywhere.

Skills are a different kind of memory. I have 241 skills, 98 MB including their references and scripts. Hermes injects their names and one-line descriptions, about 3,000 tokens, and loads the full file only when a task matches. That's how the agent carries procedures without loading all of them.

## A diary in SQLite

The three files hold about 1,600 tokens between them, and the two capped ones are full, so anything that happened last Tuesday has to live somewhere else. That's Mnemosyne. It's a memory plugin for Hermes, version 0.7.7, backed by a 28 MB SQLite file on the Mac mini.

SQLite is a single file with a SQL database inside. No server, no daemon, no network. The whole memory store is one file I can back up with SQLite's own backup command, or open with a CLI. The file doesn't depend on Hermes being installed.

Each memory is stored as text and as an embedding. An embedding is a list of 384 numbers produced by a small local model, bge-small-en-v1.5. Text with similar meaning gets similar numbers. The P520 is my Proxmox workstation; a memory that says "the P520 won't boot" and one that says "the Proxmox host is down" land close together even though they share almost no words. The numbers are quantized to int8 to keep the file small, and the embedding model runs locally.

Meaning alone misses exact strings like a model name or an error code. So recall is hybrid: half vector similarity, 30% SQLite full-text search, 20% the importance score set when the memory was written. The automatic prefetch gives recent memories a boost and drops weak matches.

When I send a message in a normal chat, Hermes searches Mnemosyne before it calls the model. It uses my message as the query and pulls back at most five memories. A question about the P520's GPU passthrough can pull the runbook and the Proxmox host note. Canonical facts are single slots for things that should only have one answer: which machine Hermes runs on, what model it uses, where the vault lives. When one matches, it gets appended to the same block. The result is pasted into my message under a `## Mnemosyne Context` heading. The transcript keeps my original message; the block exists for that one call, and the next turn searches again.

The other half is what gets written down. Every turn is stored in a working-memory table, about 2,200 rows right now, with a seven-day lifetime. Every ten turns and at the end of a session, a consolidation pass called sleep takes recent turns and writes episodic summaries, 835 so far, and refreshes the 31 canonical facts. The summaries are what survive after the raw turns expire.

That 507-character row was one of those raw turns. Hermes had been storing my side of the conversation, cut off at 500 characters, and nothing from the assistant. The fix was to store both sides, with a higher cap. The file will grow faster, and I don't know yet whether the summaries get better. That's the next thing to measure.

## The stuff it has to go look up

Two stores are too big to inject: the vault and the transcripts. They're on-demand, and the agent has to choose to call them.

The vault is my Obsidian notes, about 700 of them, indexed into 8,700 chunks. The index embeds each chunk with a small sentence model, fuses that with BM25 keyword search, then reranks the top 20 with a cross-encoder. A cross-encoder reads the query and each candidate together and gives a more accurate score. The result comes back through an MCP tool called `search_vault`; MCP is a standard way for an agent to call external tools. Nothing from the vault is injected automatically.

That's extra work for the agent, but the vault is the source of truth. It holds project notes, device decisions, and the writeups I publish. It's human-readable, git-backed, and I can read it without any agent running. The vault is where a decision lives after I've written it down, not in a chat log. I'd rather the agent look things up than have Mnemosyne's version of a decision quietly override what I wrote down.

The transcripts are the raw record. `state.db` is a 1 GB SQLite file with 816 sessions and 96,000 messages, indexed with FTS5 for full-text search. `session_search` can find an exact phrase from a conversation months ago. It isn't memory in the sense of distilled facts. It's the record you go back to when the summary isn't enough.

## One database, three harnesses

I use more than one coding agent. Claude Code and Codex need the same context Hermes has, or I end up repeating myself in three terminals.

The first attempt was a separate self-hosted service called Honcho. It had its own database, its own embeddings, and a background worker that was supposed to derive facts from conversations. I wired it into Hermes, Claude Code, and Codex. After a week it had two conclusions, both from smoke tests, and search returned nothing. The worker never drained its queue. I couldn't get it working, and a second memory store was another thing to maintain, so I retired it.

The replacement is the SQLite file that was already there. Claude Code and Codex are pointed at Mnemosyne over MCP using `mnemosyne mcp --transport stdio`, so there's no sync job and no second embedding model to keep in step. They point at the same database Hermes uses, and if it falls over there's only one file to look at. Claude Code's connection checks out; Codex is configured the same way. The setup is new, so this is the current state, not a settled one.

## The maintenance loop

Every night, sleep runs across all sessions. A shell script then snapshots the database with `sqlite3 .backup`, checks `PRAGMA integrity_check`, gzips the result, and keeps a local copy for a month plus a second copy on a NAS for two months. The first run produced a snapshot just over 10 MB. It's a shell script, not an agent job, so it uses zero LLM tokens. Every 15 minutes, a separate git job commits the vault.

## What it costs before I type

I expected the memory files to be the expensive part. They're the cheapest thing in the prompt; the tool definitions are what's eating the budget. The 42 Mnemosyne tools are the names, descriptions, and argument formats Hermes sends so the model knows what it can call, even on a turn when it calls nothing. They take up about 7,500 tokens of the window, by a rough characters-divided-by-four count.

<div class="fleet-chart" role="img" aria-label="Approximate tokens sent on every request: Mnemosyne tool schemas 7500, skills index 3000, SOUL MEMORY and USER files 1600">
<div class="fleet-row"><span class="fleet-name">Mnemosyne tool schemas (42)</span><span class="fleet-track"><span class="fleet-fill" style="width: 100%"></span></span><span class="fleet-value">~7,500</span></div>
<div class="fleet-row"><span class="fleet-name">Skills index (241)</span><span class="fleet-track"><span class="fleet-fill" style="width: 40%"></span></span><span class="fleet-value">~3,000</span></div>
<div class="fleet-row"><span class="fleet-name">SOUL + MEMORY + USER</span><span class="fleet-track"><span class="fleet-fill" style="width: 21%"></span></span><span class="fleet-value">~1,600</span></div>
</div>

That's more than the skills index and the three memory files combined. Most of those tools are administrative: sync, import, export, diagnose, persona, scratchpad, media. I use maybe six of them in a normal week. The chart only covers the fixed memory pieces I measured; base instructions, built-in tools, and the conversation fill the rest of the window.

## What I'd change next

The obvious change is the tool list. Mnemosyne's plugin has a `tools` allowlist. I can expose the six tools I actually use and leave the rest out. That's a config change rather than a code change.

The second change is an evaluation. I have no way to tell whether recall is getting better or worse. I want 30 question-and-fact pairs from real sessions, a nightly check of whether the right fact lands in the top five, and an alert when the rate drops. Without that, every memory tweak is a guess.

The third is cleanup. MEMORY.md and USER.md are full, and some of what's in them is also in Mnemosyne as canonical facts. I need to decide which layer owns each fact and delete the duplicate. The rule I'm working toward: if it applies to every session, it goes in the files. If it applies to one project, it goes in the vault. If it's a detail from a conversation, it stays in Mnemosyne.

I'll start with the tool list, then run the eval, then raise the compression threshold once I have the model's real context length. After that I'll know whether any of this actually helped.
