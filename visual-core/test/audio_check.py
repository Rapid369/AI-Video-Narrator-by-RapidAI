"""Construct a local, timed monitor mix and check the cue windows."""
from array import array
from base64 import b64decode
from io import BytesIO
import json
from pathlib import Path
import re
import sys
import wave

page, cues, monitor = map(Path, sys.argv[1:])
clips=json.loads(re.search(r'const voiceFiles=(\[.*?\])\n',page.read_text()).group(1))
items=json.loads(cues.read_text())
assert len(clips)==len(items)==2
rate=16000
track=array('h',[0])*int(rate*12.4)
assert sys.byteorder=='little'
metrics=[]
last=0
for line,clip in zip(items,clips):
    with wave.open(BytesIO(b64decode(clip,validate=True))) as src:
        assert (src.getnchannels(),src.getsampwidth(),src.getframerate())==(1,2,rate)
        data=array('h',src.readframes(src.getnframes()))
    lo=line['startMs']*16
    hi=line['endMs']*16
    assert last<=lo<lo+len(data)<=hi<=len(track)
    peak=max(map(abs,data))
    assert 500<peak<32767
    first=next(i for i,s in enumerate(data) if abs(s)>256)
    track[lo:lo+len(data)]=data
    metrics.append(dict(id=line['id'],durationMs=round(len(data)/16,2),
                        firstSampleOver256Ms=round(first/16,2),peak=peak))
    last=hi
with wave.open(str(monitor),'wb') as out:
    out.setparams((1,2,rate,0,'NONE','not compressed'))
    out.writeframes(track.tobytes())
print(json.dumps(metrics,indent=2))
