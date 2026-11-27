# Voice mode

Written 26 November 2026.

## Why

Brian, 26 November: "Put on the backlog to have a voice mode."

[The overlay](../tendy-overlay/spec.md) lets you dictate one instruction to
Home. Voice mode is a spoken conversation both ways: you talk, Home answers
aloud, and you can go on without touching the keyboard.

## What it would need

- Hearing as you speak, on this machine, with the words appearing while you
  talk. Routes found on 26 November: Apple's SpeechAnalyzer, Moonshine
  Streaming, or sherpa-onnx.
- Knowing when you have stopped (Silero's voice detection is the usual
  choice) and letting you interrupt.
- Speaking Home's answer: the system voices (AVSpeechSynthesizer) or a local
  model such as Kokoro.
- What Home says aloud is not what it writes: a spoken answer is short, and
  the full one stays in the conversation.
- Microphone permission for Tend itself, which needs the app signed with a
  stable identity first. Dictation through Handy avoids this; voice mode
  cannot.

## Not decided

Everything. This entry exists so the idea is not lost.
