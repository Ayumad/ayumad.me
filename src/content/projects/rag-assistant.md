---
title: Obsidian RAG Assistant
slug: rag-assistant
summary: Fully local hybrid retrieval over my Obsidian vault — indexed and measured, with the answer UI still to build.
stage: in-progress
status_note: Retrieval measured · serving UI not built
year: 2026
stack: Python, sentence-transformers, BM25, FastAPI, FastMCP
order: 2
---

## Problem

The vault holds decisions, build logs, and project context that are only useful when they can be found. Keyword search gets most of the way, but it misses a question phrased differently from the note that answers it. I wanted retrieval that connects the two while the vault never leaves the machine.

## Approach

Everything runs offline. A local `all-MiniLM-L6-v2` model embeds the notes on CPU, a numpy matrix holds the vectors, and an in-memory BM25 index covers exact terms. A query scores both and fuses them with a single weight. No API keys and no network at query time.

## Architecture and workflow

`ingest.py` walks the vault, splits each note on its headings into roughly 800-character chunks with 100 characters of overlap, embeds them, and writes the index to disk. `retrieve.py` exposes `search(query, k)`. Two front doors sit on top: a small FastAPI app (`GET /health`, `POST /search`) and an MCP server, so coding agents on the same machine can search the vault as a tool.

The vault lives in iCloud, which had evicted every note to a placeholder. Reads failed with a resource-deadlock error until the ingester learned to request a download, retry once, and otherwise skip and count the file.

## Important decisions

Retrieval is measured before anything generates an answer. A 40-question eval set is built from real notes, and a hit only counts when the retrieved chunk comes from the right note **and** contains the answer text. That keeps the score honest about whether the system found the fact rather than a related page.

## Current result

| Metric | Hybrid (α = 0.5) | Dense only |
| --- | --- | --- |
| Notes → chunks | 623 → 6,790 | 623 → 6,790 |
| recall@5 | **0.95** | 0.80 |
| recall@10 | **1.00** | 0.90 |
| MRR | **0.81** | 0.62 |
| p50 latency | 8.7 ms | 9.2 ms |

Caveats stay attached: the fusion weight was swept on the same 40 questions it is reported on (no held-out split), so the hybrid numbers are mildly optimistic, and latency is host-noisy. The answer-generation layer and an end-user interface are **not built**. There is no public endpoint.

## Lessons

Hybrid beat dense-only by a wide margin because the questions reuse the vault's own terms — BM25 alone scores the same on this set. A harder, paraphrased question set is the next honest test.

## Next steps

A held-out eval split, harder paraphrased questions, then a minimal read-only answer UI that cites the chunks it used.
