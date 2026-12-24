#!/usr/bin/env python3
"""Records a real `nirnay` terminal session and renders cli-mac.svg / cli-windows.svg.

macOS/Linux only (needs a pty). Uses the offline evaluation mode, a temporary
data directory and a neutral reviewer name. Playback is paced for reading.

    pip install pyte && python docs/readme/record.py
"""
import fcntl, html, json, os, pty, re, select, signal, struct, sys, tempfile, termios, time
from pathlib import Path

import pyte

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from backend.bundles.samples import SAMPLE_BUNDLES  # noqa: E402

HERE = os.path.realpath(tempfile.mkdtemp(prefix="nirnay-rec-"))
os.chdir(HERE)
Path("incident.json").write_text(json.dumps(SAMPLE_BUNDLES[0], indent=1))

def run(args):
    env={k:v for k,v in os.environ.items() if k not in ("GEMINI_API_KEY","OPENAI_API_KEY","GOOGLE_API_KEY","NO_COLOR","NIRNAY_NO_ANIM","TERM_PROGRAM")}
    env.update(TERM="xterm-256color",COLORTERM="truecolor",NIRNAY_DATA_DIR=".nirnay",NIRNAY_ALLOW_RULE_BASED="1",NIRNAY_REVIEWER="reviewer",COLUMNS="108",LINES="30")
    pid,fd=pty.fork()
    if pid==0:
        os.execve(sys.executable, [sys.executable, "-m", "backend.cli", *args], {**env, "PYTHONPATH": str(ROOT)})
    fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack("HHHH",30,108,0,0))
    out=[]; t0=time.time(); keys=['v','s','s','s']; seen=0
    while True:
        r,_,_=select.select([fd],[],[],8)
        if not r: break
        try: b=os.read(fd,4096)
        except OSError: break
        if not b: break
        out.append((time.time()-t0,b.decode("utf-8","replace")))
        all_=''.join(x for _,x in out)
        if all_.rstrip().endswith("[y/N]"):
            time.sleep(0.3); os.write(fd,b"y\r"); continue
        n=all_.count("Select an option")
        if n>seen and keys:
            seen=n; time.sleep(0.4); k=keys.pop(0); out.append((time.time()-t0,""));  os.write(fd,(k+"\r").encode())
    import signal
    if os.waitpid(pid,os.WNOHANG)[0]==0:
        print('HUNG', repr(''.join(x for _,x in out)[-300:])); os.kill(pid,signal.SIGKILL); os.waitpid(pid,0)
    return out
inv=run(["investigate","incident.json"])
text="".join(x for _,x in inv)
import re
iid=re.search(r"INC-\d{8}-[0-9A-F]{6}",text).group(0)
sess=[["nirnay investigate ./incident.json",inv],[f"nirnay decide {iid} approve",run(["decide",iid,"approve"])],["nirnay history",run(["history"])]]

COLS, ROWS = 108, 30
screen=pyte.Screen(COLS,ROWS); stream=pyte.Stream(screen)
frames=[]; T=0.0
def snap():
    rows=[]
    for y in range(ROWS):
        segs=[]; cur=None
        for x in range(COLS):
            c=screen.buffer[y][x]; k=(c.fg,c.bold)
            if cur and cur[0]==k: cur[1]+=c.data
            else: cur=[k,c.data]; segs.append(cur)
        while segs and not segs[-1][1].strip(): segs.pop()
        if segs: segs[-1][1]=segs[-1][1].rstrip()
        rows.append(tuple((a,b) for a,b in segs))
    if not frames or frames[-1][1]!=rows: frames.append((T,rows))
def clean(t):
    t=t.replace(HERE+"/.nirnay",".platform_data")
    t=re.sub(r"[^\r\n]*Engine:\s[^\r\n]*Not configured[^\r\n]*\r?\n","",t)   # no key in this recording
    return t
def pause(line):
    p=re.sub(r"\x1b\[[0-9;?]*[A-Za-z]","",line)
    if "✓" in p or "●" in p: return .42
    if "↳" in p: return .22
    if "Select an option" in p or "[y/N]" in p: return 1.6
    if re.match(r"\s*\d\. [A-Z]",p) or "INVESTIGATION" in p: return .7
    return .07
for cmd,ev in sess:
    stream.feed("\x1b[38;2;79;148;255m❯\x1b[0m "); snap()
    for ch in cmd:
        T+=.035; stream.feed(ch); snap()
    T+=.6; stream.feed("\r\n"); snap()
    text=clean("".join(x for _,x in ev))
    for piece in re.split(r"(?<=\n)",text):
        if not piece: continue
        stream.feed(piece); T+=pause(piece); snap()
        if "Select an option" in piece or "[y/N]" in piece: T+=.6
    T+=1.8; stream.feed("\r\n"); snap()
TOTAL=T+4.0
NAMED=dict(default="#d6d6d6",black="#666666",red="#ff6b6b",green="#3fd07a",yellow="#e5c07b",brown="#e5c07b",blue="#4f94ff",magenta="#c792ea",cyan="#8cd9f2",white="#eeeeee")
def color(k):
    fg,bold=k
    if re.fullmatch(r"[0-9a-f]{6}",fg): return "#"+fg
    return "#ffffff" if bold and fg=="default" else NAMED.get(fg,"#d6d6d6")
CW,LH,PAD,TOP=8.4,19,18,44
W=int(COLS*CW+PAD*2); H=ROWS*LH+TOP+PAD
spans={}
for i,(t,rows) in enumerate(frames):
    end=frames[i+1][0] if i+1<len(frames) else TOTAL
    for y,row in enumerate(rows):
        if not row: continue
        iv=spans.setdefault((y,row),[])
        if iv and abs(iv[-1][1]-t)<1e-9: iv[-1][1]=end
        else: iv.append([t,end])
def anim(iv):
    times=[0.0]; vals=["hidden"]
    for a,b in iv:
        for tm,v in ((a,"visible"),(b,"hidden")):
            if tm>=TOTAL: continue
            k=round(tm/TOTAL,5)
            if k<=times[-1]: vals[-1]=v
            else: times.append(k); vals.append(v)
    return (f'<animate attributeName="visibility" calcMode="discrete" dur="{TOTAL:.2f}s" repeatCount="indefinite" '
            f'values="{";".join(vals)}" keyTimes="{";".join(f"{x:g}" for x in times)}"/>')
body=[]
for (y,row),iv in spans.items():
    x=0; parts=[]
    for k,txt in row:
        if txt.strip():
            lead=len(txt)-len(txt.lstrip(" ")); s=txt.strip(" ")
            parts.append(f'<text x="{PAD+(x+lead)*CW:.1f}" y="{TOP+14+y*LH}" textLength="{len(s)*CW:.1f}" lengthAdjust="spacingAndGlyphs" fill="{color(k)}"{" font-weight=\'700\'" if k[1] else ""} xml:space="preserve">{html.escape(s)}</text>')
        x+=len(txt)
    body.append(f'<g visibility="hidden">{anim(iv)}{"".join(parts)}</g>')
MONO="ui-monospace,SFMono-Regular,'Cascadia Mono',Menlo,Consolas,monospace"
def chrome(os_):
    r=12 if os_=="mac" else 8
    s=f'<rect width="{W}" height="{H}" rx="{r}" fill="#0c0c0e" stroke="#2e2e33"/><path d="M0 34V{r}Q0 0 {r} 0H{W-r}Q{W} 0 {W} {r}V34Z" fill="#1b1b1f"/>'
    if os_=="mac":
        s+="".join(f'<circle cx="{20+i*20}" cy="17" r="6" fill="{c}"/>' for i,c in enumerate(["#ff5f57","#febc2e","#28c840"]))
        s+=f'<text x="{W/2}" y="22" text-anchor="middle" font-family="sans-serif" font-size="12.5" fill="#9a9a9a">nirnay</text>'
    else:
        s+=f'<path d="M8 34V12q0-6 6-6h150q6 0 6 6v22Z" fill="#0c0c0e"/><text x="22" y="24" font-family="Segoe UI,sans-serif" font-size="12" fill="#ddd">&gt;_  nirnay</text>'
        s+=f'<g stroke="#bbb" fill="none"><path d="M{W-108} 17h10"/><rect x="{W-70}" y="12" width="10" height="10"/><path d="M{W-32} 12l10 10M{W-22} 12l-10 10"/></g>'
    return s
for os_ in ("mac","windows"):
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{chrome(os_)}<g font-family="{MONO}" font-size="14">{"".join(body)}</g></svg>'
    open(OUT / f"cli-{os_}.svg","w").write(svg)
print(f"{len(frames)} frames, {TOTAL:.0f}s")
