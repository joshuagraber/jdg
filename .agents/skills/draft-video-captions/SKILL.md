---
name: draft-video-captions
description: Generate a local WebVTT caption draft from a video or audio file for the JDG fragments CMS. Use when asked to draft captions locally; do not publish or upload them automatically.
---

# Draft video captions locally

Use `whisper-cli` from whisper.cpp and `ffmpeg`. Transcription runs on the user's machine; do not send the media to an external service. Check `command -v ffmpeg` and `command -v whisper-cli`, and locate a compatible local GGML Whisper model. If none is available, tell the user that a model must be obtained; do not claim transcription ran. Choose a multilingual model when the spoken language is not English.

For a user-provided input and explicitly chosen output location, convert the audio to a temporary mono 16 kHz WAV using ffmpeg, then run `whisper-cli -m MODEL -f WAV -l auto -ovtt -of OUTPUT_PREFIX`. Use shell-safe paths, do not overwrite existing output, and clean up the temporary WAV. Do not edit or publish the source video or the CMS post.

Review the generated VTT against the media for speech accuracy, timings, speaker changes and meaningful sounds before presenting it as ready. Machine transcription is a draft; never claim manual review occurred unless it did. Report the output path and what remains to be reviewed.
