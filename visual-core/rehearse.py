"""Start the local fixtures, run one cross-language rehearsal, then tear down.

Needs Python 3.11+, aiohttp 3.14, Node 24 and FFmpeg with flite. Uses a random
loopback port, no API keys, uploads, camera, microphone or cloud connection.
"""
import asyncio
from base64 import b64encode
import json
from pathlib import Path
import os
import secrets
import subprocess
import sys
import wave

from aiohttp import web

ROOT = Path(__file__).resolve().parent
LINES = ("Goal for Harbor. One to nil.", "Correction. No goal. Still nil nil.")
KEYS = ["manual", "goal", "system", "count", "minutes", "owner"]


def local_pcm(text):
    if text not in LINES:
        raise ValueError("unknown fixture")
    return subprocess.check_output([
        "ffmpeg", "-nostdin", "-loglevel", "error", "-f", "lavfi",
        "-i", f"flite=text='{text}':voice=slt", "-af", "atempo=1.10",
        "-ar", "24000", "-ac", "1", "-f", "s16le", "pipe:1"], timeout=8)


async def exercise():
    nonce = secrets.token_hex(24)
    pcm = {s: local_pcm(s) for s in LINES}
    usage = dict(signaling=0, proposals=0, speech=0)
    protocol = 'fixture-' + nonce

    async def live(request):
        if not secrets.compare_digest(request.headers.get("x-rehearsal", ""), nonce):
            raise web.HTTPForbidden()
        data = await request.json()
        if (data["session"]["model"] != "gpt-live-1.2" or
            data["session"]["delegation"] != {"type": "client"} or
            data["transport"]["type"] != "webrtc" or
            "H264/90000" not in data["transport"]["sdp"]):
            raise web.HTTPBadRequest()
        usage['signaling'] += 1
        return web.json_response({"session": {"id": "live_fixture"}, "transport": {
            "type": "webrtc", "sdp": "v=0\r\ns=synthetic-answer\r\n"}}, status=201)

    async def astra(request):
        if not secrets.compare_digest(request.headers.get("x-rehearsal", ""), nonce):
            raise web.HTTPForbidden()
        data = await request.json()
        if (data["model"] != "gpt-6.3-astra" or data["store"] is not False or
            data["text"]["format"]["strict"] is not True or data.get("tools")):
            raise web.HTTPBadRequest()
        facts = json.loads(data["input"])
        ids = [f['id'] for f in facts]
        suffix=ids[0].split('_')[-1]
        if len(suffix)!=36 or ids != ['answer-' + k + '_' + suffix for k in KEYS]:
            raise web.HTTPBadRequest()
        usage['proposals'] += 1
        values = [f['text'].split('? ')[-1] for f in facts]
        _, priority, system, count, minutes, owner = values
        pilot = ("Prepare draft invoices in a QuickBooks test account" if system == "QuickBooks"
                 else "Stage a separate import sheet")
        measure = ("Compare median handling time per record and check every total."
                   if priority == "Time spent" else "Count mismatches per 20 records.")
        draft = {
            "problem": f"Staff retype {count} records each week at {minutes} minutes apiece.",
            "pilot": pilot + " for 20 examples. Flag duplicate numbers and missing values.",
            "reviewer": owner, "success_measure": measure,
            "open_questions": ["Which fields need mapping?", "Who can authorize a test export?"],
            "evidence_ids": ids
        }
        return web.json_response({"id": "resp_synthetic", "status": "completed", "output": [
            {"type": "message", "status": "completed", "role": "assistant", "content": [
                {"type": "output_text", "text": json.dumps(draft)}]}]})

    async def voice(request):
        if (request.headers.get("Sec-WebSocket-Protocol") != protocol or
            request.query.get("model") != "gpt-realtime-2.1-mini"):
            raise web.HTTPForbidden()
        sock = web.WebSocketResponse(protocols=[protocol],max_msg_size=32768)
        await sock.prepare(request)
        counter = 0

        async def emit(kind, **fields):
            nonlocal counter
            counter += 1
            await sock.send_json(dict(type=kind, event_id=f'evt_{counter}', **fields))

        await emit("session.created", session=dict(id="session_synthetic"))
        config = await sock.receive_json(timeout=3)
        if config['type'] != 'session.update' or config['session']['tools'] != []:
            await sock.close()
            return sock
        await emit("session.updated", session=dict(id="session_synthetic", **config["session"]))
        event = await sock.receive_json(timeout=3)
        body = event["response"]
        text = body["input"][0]["content"][0]["text"]
        if event["type"] != "response.create" or body["conversation"] != "none" or text not in pcm:
            await sock.close()
            return sock
        usage["speech"] += 1
        rid = f"resp_{usage['speech']}"
        info = dict(id=rid, metadata=body["metadata"])
        await emit("response.created", response=dict(status="in_progress", **info))
        ids = dict(response_id=rid, item_id="message_fixture", output_index=0, content_index=0)
        for i in range(0, len(pcm[text]), 4800):
            raw = pcm[text][i:i+4800]
            await emit("response.output_audio.delta", delta=b64encode(raw).decode(), **ids)
        await emit("response.output_audio.done", **ids)
        # Negative test. A complete waveform must still be discarded on a bad transcript.
        transcript = "Two to nil." if body["metadata"]["cue_id"] == "mismatch" else text
        await emit("response.output_audio_transcript.done", transcript=transcript, **ids)
        item = dict(id="message_fixture", type="message", role="assistant", status="completed",
                    content=[dict(type="output_audio", transcript=transcript)])
        await emit("response.done", response=dict(status="completed", output=[item], **info))
        await sock.close()
        return sock

    app = web.Application(client_max_size=65536)
    app.router.add_post('/v1/live/sessions', live)
    app.router.add_post('/v1/responses', astra)
    app.router.add_get('/v1/realtime', voice)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    try:
        site = web.TCPSite(runner, '127.0.0.1', 0)
        await site.start()
        port = runner.addresses[0][1]
        child = await asyncio.create_subprocess_exec(
            "node", "live/rehearsal.mjs", cwd=ROOT,
            env={k:os.environ[k] for k in ["PATH","SystemRoot"] if k in os.environ},
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)
        try:
            stdout,_ = await asyncio.wait_for(child.communicate(json.dumps(
                {"port":port,"nonce":nonce}).encode()), 20)
        except asyncio.TimeoutError:
            child.kill()
            await child.wait()
            raise
        if child.returncode:
            raise RuntimeError('rehearsal did not complete')
    finally:
        await runner.cleanup()

    from base64 import b64decode
    result = json.loads(stdout)
    if usage != dict(signaling=1, proposals=1, speech=3):
        raise RuntimeError('unexpected number of fixture calls')
    result["loopbackRequests"] = usage
    mix = bytearray(12400*48)
    if len(result['auditions']) != 2:
        raise RuntimeError("missing audio")
    for item,line,t in zip(result["auditions"],LINES,[2800,8800]):
        data = b64decode(item.pop("samples"), validate=True)
        if (data != pcm[line] or item["cueMs"] != t or
            not 48000 < len(data) < 144000 or item["text"] != line):
            raise RuntimeError("mismatched audio or cue timing")
        item["verifiedSamples"] = len(data)//2
        mix[t*48:t*48+len(data)] = data
    if len(sys.argv) == 2:
        folder = Path(sys.argv[1])
        folder.mkdir(parents=True, exist_ok=True)
        with (folder/'monitor.wav').open('xb') as dest:
            with wave.open(dest, 'wb') as w:
                w.setparams((1,2,24000,0,'NONE','uncompressed'))
                w.writeframes(bytes(mix))
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    asyncio.run(exercise())
