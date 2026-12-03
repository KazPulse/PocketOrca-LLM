# Russian offline speech on Android

Updated: 2026-12-03

## Recommended first integration: Piper Russian voices via sherpa-onnx

PocketOrca already ships sherpa-onnx OfflineTts and has a VITS configuration path. The first practical Russian offline TTS target is therefore a Piper VITS voice pack, not a second speech runtime.

Candidate packs documented by sherpa-onnx:

- `ru_RU-irina-medium` — first voice to benchmark for latency and naturalness.
- `ru_RU-ruslan-medium` — alternative voice; its published license is CC BY-NC-SA 4.0, which is non-commercial.
- Also review `ru_RU-denis-medium` and `ru_RU-dmitri-medium` when comparing voice quality and provenance.

Model pages:
- https://k2-fsa.github.io/sherpa/onnx/tts/all/Russian/vits-piper-ru_RU-irina-medium.html
- https://k2-fsa.github.io/sherpa/onnx/tts/all/Russian/vits-piper-ru_RU-ruslan-medium.html

### Why this patch is needed

The existing VITS importer required both `lexicon.txt` and `dict/`. Standard Piper packs instead use `espeak-ng-data/` for phonemization. The VITS validator now recognizes that directory as the Piper layout and does not demand the Melo-specific lexicon and jieba dictionary. `TtsConfigFactory` already passes `espeak-ng-data` as VITS `dataDir`.

Expected Piper pack contents:
- `model.onnx` (or another supported `model*.onnx` filename)
- `tokens.txt`
- `espeak-ng-data/`

The current in-app archive importer accepts ZIP and TAR.GZ. sherpa's downloadable model archives may be TAR.BZ2; repack the model directory as ZIP for import rather than adding a new bzip2 dependency just for this first voice.

## Other Russian engines considered

| Engine | Strengths | Trade-offs |
|---|---|---|
| Piper VITS | Offline, compact, ONNX, already fits sherpa VITS integration | Voice licenses/provenance vary; pronunciation quality varies by voice |
| Silero TTS v5.6 RU | Russian stress prediction, homographs, question intonation, multiple voices | Separate PyTorch/JIT runtime path; v5.6 RU model license is CC BY-NC-SA |
| Vosk-TTS | Several Russian voices; ONNX VITS + prosody model packages exist | Heavier and more complex; prosody/BERT model path is not the current simple VITS config |
| Android RHVoice | Useful offline fallback through Android system TTS | Less neural/natural than modern neural voices |
| Cloud TTS | Often excellent quality and broad voice choice | Network required; privacy and service-cost trade-offs |

Do not confuse Silero's `v5_cis_base` MIT-licensed models with the separate `v5.6_ru` model family. The latter has different capabilities and licensing. Check the exact model-card and weight license before bundling or redistributing any voice.

Useful project references:
- https://github.com/snakers4/silero-models
- https://github.com/snakers4/silero-models/blob/master/LICENSE
- https://github.com/snakers4/silero-models/blob/master/LICENSE_CIS
- https://github.com/alphacep/vosk-tts
- https://huggingface.co/septagrammer/lectus-voices
- https://rhvoice.com/android_support

## Xiaomi 15 (16 GB) validation plan

Desktop real-time-factor results are only a screening signal, not a phone performance guarantee. On the target device, measure:

1. Cold model load time and resident memory.
2. Time to first audio for a short sentence.
3. Sustained real-time factor for 30–60 seconds of Russian text.
4. Pronunciation of names, dates, numbers, abbreviations, and ё/е-sensitive words.
5. Latency while a local LLM is generating tokens at the same time.
6. Thermal throttling after repeated speech playback.

The current TTS thread policy can use up to six CPU threads. That may contend with LLM inference on a phone. Make thread count a device-tested setting before optimizing for peak isolated TTS throughput. Start with two or three threads during simultaneous LLM generation and compare perceived chat latency.

## Russian STT is a separate follow-up

The current bundled SenseVoice setup is not configured for Russian. Do not present it as Russian-capable merely because the chat UI already has a microphone button. Candidate paths include a sherpa-onnx GigaAM integration or a separately benchmarked streaming recognizer. Evaluate labeled Russian WER and on-device streaming latency before choosing one.