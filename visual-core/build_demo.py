"""Build one offline HTML demo from reviewed sources. Needs FFmpeg with flite."""
import base64
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import wave

root = Path(__file__).resolve().parent

def load(name):
    return (root / name).read_text(encoding="utf-8")

def clip(text):
    if not re.fullmatch(r"[A-Za-z .]{1,80}", text):
        raise ValueError("Only built-in voice lines are allowed")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'line.wav'
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i',
                        f"flite=text='{text}':voice=slt", '-af', 'atempo=1.10',
                        '-ar','16000','-ac','1',str(path)], check=True)
        with wave.open(str(path)) as w:
            assert 0.5 < w.getnframes()/w.getframerate() < 3
        return base64.b64encode(path.read_bytes()).decode()

def build():
    samples = re.sub(r"^import .*?$", "", load("samples.mjs"), flags=re.M)
    module = re.sub(r"^export ", "", load("core.mjs") + "\n" + samples, flags=re.M)
    texts = json.loads(subprocess.check_output(['node','--input-type=module','-e',
        "import {speech} from './core.mjs'; console.log(JSON.stringify(speech))"],cwd=root))
    ui = load("ui.js").replace("/*SOUNDS*/", json.dumps(list(map(clip,texts))))
    script = "'use strict';\n" + module + "\n" + ui
    if "</script" in script.lower():
        raise ValueError("invalid inline script")
    notice = "<!--\n" + load("LICENSE.roboflow") + "\n-->"
    return load("demo.html").replace("/*ENGINE*/",script).replace("</html>",notice+"\n</html>")

if __name__ == "__main__":
    Path(sys.argv[1] if len(sys.argv)>1 else "RapidAi-Visual-Lab.html").write_text(build(),encoding="utf-8")
