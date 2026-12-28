#!/usr/bin/env python3 -I
# prints markdown tables from results/*.json  (python3 -I tables.py)
import json,glob,os
d=os.path.dirname(os.path.abspath(__file__))+'/results/'
runs=['A','B','C','D','E','F']
R={n:json.load(open(d+n+'.json')) for n in runs if os.path.exists(d+n+'.json')}
f=lambda x,n=0:'-' if x is None else (f'{x:.{n}f}')
print('### Runs: busy % and event-gap distribution\n')
print('| run | what | wall s | main busy % | worker busy % | rAF gap p50/p95/max ms | update gap p50/p95/max ms | updates/s |')
print('|---|---|---|---|---|---|---|---|')
for n,r in R.items():
    s=r['summary']; w=[v for k,v in s.items() if k.startswith('worker')]
    print(f"| {n} | {r['mode']} {r['arg']} | {r['wallSec']:.0f} | {s['main']['busyPct']} | {w[0]['busyPct'] if w else '-'} | {f(r['raf']['p50'])}/{f(r['raf']['p95'])}/{f(r['raf']['max'])} | {f(r['upd']['p50'])}/{f(r['upd']['p95'])}/{f(r['upd']['max'])} | {f(r['upd']['meanHz'],1)} |")
print('\n### Where the time goes (ms of sampled self time; run length in the first table)\n')
cats=['mod JS (realm/redsteel)','Java long arithmetic (TeaVM Long_*)','TeaVM runtime ($rt_*)','lighting','block placing / world','meshing / chunk render','packets / network','entities / rendering other','other game code','native/program (WebGL, GC-less natives)','GC','idle']
for thread in ['main','worker']:
    print(f'\n**{thread} thread**\n'); print('| category | '+' | '.join(R)+' |'); print('|---|'+'---|'*len(R))
    for c in cats:
        row=[]
        for n,r in R.items():
            v=[v for k,v in r['summary'].items() if k.startswith(thread)]
            row.append(str(v[0]['cats'].get(c,0)) if v else '-')
        print(f'| {c} | '+' | '.join(row)+' |')
for n,r in R.items():
    for k,v in r['summary'].items():
        print(f'\n**Run {n} {k}: top 15 by self time (ms)**\n'); print('| fn | ms |'); print('|---|---|')
        for t in v['top15']: print(f"| `{t['fn'].replace('ModAPI.hooks.methods.','')}` | {t['ms']} |")
        print('\nlongest busy bursts (start ms, duration ms, top functions):')
        for b in v.get('bursts',[]): print(f"- {b['startMs']} ms, {b['durMs']} ms: {', '.join(b['top'])}")
c=d+'cmdA.json'
if os.path.exists(c):
    X=json.load(open(c)); print('\n### Single commands in empty sky (5 reps, 6 s window each, no mods)\n')
    bm=sum(t['mainBusyMs'] for t in X['baseline'])/len(X['baseline']); bw=sum(t['workerBusyMs'] for t in X['baseline'])/len(X['baseline'])
    print(f'baseline (no command, 6 s): main busy {bm:.0f} ms, worker busy {bw:.0f} ms, max update gap {max(t["maxUpdGap"] for t in X["baseline"])} ms\n')
    print('| command | main busy ms (mean / max) | extra over baseline (mean) | worker busy ms (mean / max) | extra | worst update gap ms (mean / max) |'); print('|---|---|---|---|---|---|')
    for k,v in X['types'].items():
        m=[t['mainBusyMs'] for t in v]; w=[t['workerBusyMs'] for t in v]; g=[t['maxUpdGap'] for t in v]
        print(f"| {k} | {sum(m)/5:.0f} / {max(m)} | {sum(m)/5-bm:+.0f} | {sum(w)/5:.0f} / {max(w)} | {sum(w)/5-bw:+.0f} | {sum(g)/5:.0f} / {max(g)} |")
