# RapidAi visual lab

An offline prototype for a business consultant and an Audible Sports soccer commentator. It runs on generated test frames and local voice clips. There is no upload endpoint, camera capture, OpenAI connection, customer messaging or broadcast output in this revision.

## Rehearse the live protocols locally

The [local rehearsal](visual-core/LIVE-REHEARSAL.md) exercises signaling, discovery, proposal review and speech approval against a temporary simulator on 127.0.0.1. Use Node 24, Python 3.12 with aiohttp 3.14.5, and FFmpeg with libx264, libopus and flite. No account, API key or customer media is needed.

```sh
cd visual-core
node test/codec-check.mjs
python3 -B rehearse.py
```

## Try the offline visual lab

Use Node 24, Python 3.11 or newer, and an FFmpeg build with FFV1 and the flite filter for the audio demo. The offline lab runs without npm or pip dependencies. No credentials are needed.

```sh
cd visual-core
node run.mjs
node --test test/*.test.mjs
python3 -B -m unittest -v test_cues
node stress.mjs
node test/stream-check.mjs
python3 -B build_demo.py
node test/demo-check.mjs RapidAi-Visual-Lab.html
node run.mjs --cues > cues.json
python3 -B cues.py < cues.json > monitor.vtt
python3 -B test/audio_check.py RapidAi-Visual-Lab.html cues.json monitor.wav
node run.mjs --plans
```

Open the generated HTML file locally in a JavaScript-enabled browser. In Consultant, try Automatic before trying Retyped. In Play-by-play, turn on sound, then select Play. Change the scenario to test a conflicting score, a replay or an unconfirmed goal. Costs gives adjustable usage examples.

The goal line, ball color, number templates, teams and score states are fixed for these fixtures. The stress test is a regression check. It cannot measure real sports accuracy. The sample proposal is a rules-based draft for human review. The provider plans are inert data.

## Development notes

- [Architecture and boundaries](visual-core/DESIGN.md) describes the integration and verification steps.
- [Original project description](https://github.com/Rapid369/AI-Video-Narrator-by-RapidAI/blob/d2e4b1906745c8fcf01db3aa692d7b55e33abdd1/README.md) documents the earlier Flask concept. That snapshot includes media and documentation only. Its installation commands and endpoints are historical.
- The schema in `visual-core/narrator.sql` is recovered from the original README. The ball selector adapts the [Roboflow tracker](https://github.com/Rapid369/sports/blob/06053616f1f8a8ae1fa936eb00dcdc2e4f888bb1/sports/common/ball.py#L68-L103). Its [MIT notice](visual-core/LICENSE.roboflow) applies to that component.
- Tool correlation follows the documented Realtime API protocol. The legacy assistant and its desktop permissions are excluded.

Keep customer or game material out of this sample. Review rights, consent, account access, budgets, data retention, latency and producer controls before connecting a service. No release or paid operation is authorized by this code.
