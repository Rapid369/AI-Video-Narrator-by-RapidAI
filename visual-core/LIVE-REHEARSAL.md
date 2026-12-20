# Rehearsing a live customer demonstration and a soccer call

The two products share a clocked observation stream. Customer follow-ups require operator-confirmed answers. The soccer monitor requires agreement between the ball track, score graphic and a simulated scorer. The two sessions and their evidence stay separate.

## Reproduce the run

From the visual-core directory, use Node 24, Python 3.12 with aiohttp 3.14.5 and FFmpeg 7.1.6 with FFV1, libx264, libopus and flite. These are the tested versions. There is no npm dependency. Use a fresh destination to write a WAV, or omit the last argument for a JSON-only run.

```sh
node --test test/*.test.mjs
python3 -B -m unittest -v test_cues
node test/stream-check.mjs
node test/codec-check.mjs
node stress.mjs
python3 -B rehearse.py local-audition
```

The simulator binds to a temporary IPv4 loopback port. It generates a per-run secret, launches a Node client with a small environment and shuts down after the exercise. The request plans retain their documented model and URL fields for validation. The client constructs every actual address from 127.0.0.1 and the allocated port. The fixture accepts no real media path, credentials or remote endpoint. It cannot call a model, write invoices, send a proposal or play program audio.

## What to expect

| Component | What runs | What the simulator supplies |
| --- | --- | --- |
| `live/codec.mjs`, `live/fixture-normalize.mjs` | H.264 4:2:0 and Opus encode and decode. Restore the known digits and ball after lossy compression. Check each 100 ms tone window. | Fixed geometry, generated pixels, timestamps, replay flags and scorer messages. |
| `live/peer.mjs` | Separate mic and share consent, send-only transceiver, channel start, cancellation and track release. | Stub peer, tracks, SDP and control events. No real media negotiation, ICE, camera or mic. |
| `live/consultant.mjs` | One outstanding question, explicit confirmation, duplicate suppression, evidence IDs scoped to a draft, invalidation on edit and reviewer check. | Six scripted answers and a deterministic response in the proposed Astra schema. |
| `live/transport.mjs`, `rehearse.py` | Two HTTP POSTs, three WebSocket sessions, reply limits, timeouts and cancellation. | Local session answer, draft, two precomputed voice clips and a deliberate transcript mismatch. |
| `live/collector.mjs`, `live/desk.mjs` | Correlate event, response, item and cue IDs. Check 24 kHz PCM, completion, transcript, deadline, mute, reversal and one-time audition. | Local flite voice, synthetic timeline, simulated producer button and monitor mix. |
| `live/rehearsal.mjs` | Run the entire example and assert its result. | Synthetic media only. The two streams run in sequence. |

### RapidAi

A matching work-order number in the billing form at 1.4 s prompts a question about retyping. The operator confirms manual entry, time as the priority, QuickBooks as the destination, 60 records per week, four minutes per record and bookkeeper review. All six duplicate requests are ignored. A separate draft request submits only the confirmed answers. Changing an answer invalidates the dependent fields and older responses.

The estimate is four staff hours of current work each week. Actual savings remain unknown. The draft proposes 20 test invoices, flags duplicates and missing values, and asks the bookkeeper to compare median handling time and check every total. The open questions concern field mapping and permission to export. Matching evidence IDs alone cannot verify the prose. RapidAi must still review the content.

### Audible Sports

The ball crosses at 2.2 s, the graphic updates at 2.6 s and the scorer confirms at 2.8 s. The preview suppresses the replay at 5.6 s. The score graphic resets at 8.4 s and the scorer overturns the goal at 8.8 s. A correction is eligible only after audition of the original. An unheard goal and its reversal remain silent.

The third socket delivers a complete waveform with a conflicting score in its transcript. The collector discards it. This test verifies the transcript check. It cannot detect inaccurate speech paired with a correct transcript. A producer must audition audio.

The WAV places prepared audio at the scripted cue times. The 600 ms wait is a scenario setting. First-chunk and total times in the JSON measure local transport of precomputed audio. Neither represents real camera-to-speaker delay. A live trial needs separate timestamps for capture, decision, generation, producer release and actual output.

### Limits and next checks

The original exact-color reader lost all five events in the compressed fixture set. The adapter for this 320 × 180 drawing restored two field matches, two goals and one reversal. All seven negative clips stayed silent. Preserve these tests when replacing the adapter with real OCR and tracking. Fixed colors, 2D geometry and a synthetic scorer provide no estimate of real-game accuracy.

Future work requires a real browser negotiation test with generated media, independent labeled events and controlled network delay. Verify redaction, tenant isolation, right to use media, quotas, model access, persistent score history, human release and failover before any production trial. [Design and official API references](DESIGN.md) cover the proposed service boundaries. The paid path remains absent.
