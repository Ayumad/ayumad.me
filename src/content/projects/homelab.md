---
title: Homelab
slug: homelab
summary: A private Proxmox and ZFS foundation for local AI, storage, media, and experiments.
stage: in-progress
status_note: Private infrastructure · active build
year: 2026
stack: ThinkStation P520, Proxmox VE, ZFS, GPU passthrough, Docker
order: 3
---

## Problem

Local services are most useful when they are available, but experimentation is most useful when it is safe to break things. The homelab is the boundary between those goals: a place to run local AI, storage, media, and small services without coupling every experiment to a daily machine.

## Approach

The foundation is a Lenovo ThinkStation P520 running Proxmox with a ZFS storage pool. A dedicated VM has GPU passthrough configured for local workloads. Core services and experiments are kept conceptually separate so a failed container or driver change has a small blast radius.

## Architecture and workflow

Proxmox provides the host boundary, ZFS provides a durable storage layer, and virtual machines or containers provide workload boundaries. The GPU path is treated as infrastructure, not as an assumption that every service can use it. A change is tested in the smallest relevant guest, documented in a field note, and only then considered for a more permanent service.

This article intentionally omits private network addresses, credentials, service account details, and topology that would make the home installation less safe. The public [P520 GPU passthrough journal](/journal/gpu-passthrough-p520) covers the hardware lesson without turning the site into an operations manual.

## Important decisions

Separating experiments from the host is the key tradeoff. It adds a little management overhead, but it makes recovery and rollback understandable. The second decision is to keep local inference close to the data it serves while treating any future external integration as an explicit boundary.

## Current result

The P520 runs Proxmox with a RAIDZ1 `tank` pool (≈14.5 TiB usable) and a single RTX 3060 that switches between media transcoding and local AI. On top sit 40+ self-hosted services — media, photos, documents, password manager, git, home automation — with Prometheus/Grafana and Uptime Kuma watching them and nightly backups to the pool. A restore drill brought a cold backup up in a scratch guest in 11 seconds. Open work: off-machine backups for the Mac mini, backup retention, and publishing media through the reverse proxy. The live state is on [/status](/status).

## Lessons

Infrastructure becomes easier to reason about when the host has fewer responsibilities. A homelab is not a list of hardware; it is a set of failure boundaries and recovery habits.

## Next steps

Next steps are service hardening, storage and backup documentation, and carefully staged local AI workloads. Public updates will stay at the architectural level.
