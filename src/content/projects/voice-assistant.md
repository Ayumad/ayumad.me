---
title: Voice Assistant
slug: voice-assistant
summary: A planned voice-first interface for Hermes using local or self-hosted speech tools.
stage: planned
status_note: Deferred · hardware dependency
year: 2026
stack: Raspberry Pi, Home Assistant Assist, Wake word, STT, TTS
order: 2
---

## Problem

Hermes is useful when a keyboard or phone is nearby, but some requests are better as a short spoken interaction. A local voice surface could make the agent feel present without sending every room conversation to a hosted assistant.

## Approach

The proposed system would pair a Raspberry Pi with a USB microphone and speaker, use Home Assistant Assist as the device-facing layer, and route a recognized request to Hermes. A wake-word detector, speech-to-text stage, agent call, and text-to-speech response would form the core loop. Local or self-hosted components are preferred so the system can be paused, inspected, and replaced independently.

## Architecture and workflow

The future pipeline is deliberately small: wake word → capture → transcription → Hermes request → response → speech. Home Assistant would provide device orchestration while Hermes remains the reasoning and memory boundary. The first version should be read-only for household actions until the transcription and confirmation behavior are trustworthy. No webhook or production voice endpoint exists today.

## Important decisions

The project is deferred because hardware and environment matter. A microphone, speaker, room placement, wake-word false positives, and dependency support all affect whether the experience is useful. Keeping those constraints explicit is better than presenting a diagram as if it were an installed system.

## Current result

This is a planned and deferred project. The Raspberry Pi/Home Assistant/Hermes direction is documented, but there is no deployed assistant, registered wake-word service, or public demo to operate.

## Lessons

Voice interfaces hide complexity behind a single sentence. A reliable system needs visible state, a clear listening boundary, and a way to recover when the transcript is wrong.

## Next steps

The project can resume once the audio hardware and dependency path are available. The first implementation should measure false activations, transcription quality, latency, and confirmation behavior before adding autonomous home actions.
