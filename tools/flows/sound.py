#!/usr/bin/env python3
"""What a flow's recordings hold, on the genuine phone (e1200-hle) and on the web, compared.

    python3 tools/flows/sound.py FLOW|PREFIX ...         # after flow.py capture and flow.py web
    python3 tools/flows/sound.py -v FLOW                 # every sound event, not only the summary

A flow's `record start NAME` / `record stop` steps give refs/hle/FLOW/NAME.wav.gz (e1200-hle's own
recorder: 20 kHz mono, emulated time, silence where the DSP made no sound) and
shots/flows/FLOW/NAME.wav (the web's sound/index.ts, the same way). Both start at the same moment
of the flow, so their times compare directly.

For each recording:
- the samples: identical, or how many differ and by how much; if they differ, whether one is the
  other shifted by a whole number of samples (then the synthesis is the same and only the start
  differs);
- the sound events (runs of sound between at least 20 ms of digital silence): onset and length
  in ms, level (RMS dBFS), and pitches (the strongest spectral peaks, Hz) on both sides, paired in
  order, with the differences.
vib.json (a `vib` step) gives the vibrator's timeline on both sides.
"""
import json, os, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
REFS = os.path.join(REPO, 'refs', 'hle')
WEB = os.path.join(REPO, 'shots', 'flows')
RATE = 20000


def read(path):
    if not os.path.exists(path) and os.path.exists(path + '.gz'):
        path += '.gz'
    if path.endswith('.gz'):
        import gzip, io
        f = io.BytesIO(gzip.open(path).read())
    else:
        f = open(path, 'rb')
    with wave.open(f) as w:
        return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.int32)


def events(sig, gap_ms=20):
    """[(start, end)] sample indices of runs of sound separated by >= gap_ms of exact silence"""
    nz = np.flatnonzero(sig)
    if not len(nz):
        return []
    out, s, last = [], nz[0], nz[0]
    gap = RATE * gap_ms // 1000
    for i in nz[1:]:
        if i - last > gap:
            out.append((s, last + 1))
            s = i
        last = i
    out.append((s, last + 1))
    return out


def pitches(x, n=3):
    """The n strongest spectral peaks (Hz), at least 40 Hz apart, within 30 dB of the strongest."""
    if len(x) < 64:
        return []
    w = np.hanning(len(x))
    m = np.abs(np.fft.rfft(x * w, n=max(len(x), 8192)))
    f = np.fft.rfftfreq(max(len(x), 8192), 1 / RATE)
    m[f < 50] = 0
    out = []
    top = m.max()
    for _ in range(n):
        k = int(np.argmax(m))
        if m[k] <= 0 or m[k] < top * 10 ** (-30 / 20):
            break
        # parabolic interpolation on the log magnitude
        if 0 < k < len(m) - 1 and m[k - 1] > 0 and m[k + 1] > 0:
            a, b, c = np.log(m[k - 1]), np.log(m[k]), np.log(m[k + 1])
            d = 0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0
        else:
            d = 0
        out.append(round(float(f[k] + d * (f[1] - f[0])), 1))
        lo, hi = np.searchsorted(f, f[k] - 40), np.searchsorted(f, f[k] + 40)
        m[lo:hi] = 0
    return sorted(out)


def describe(sig):
    out = []
    for a, b in events(sig):
        x = sig[a:b].astype(np.float64) / 32768
        rms = float(np.sqrt((x ** 2).mean()))
        out.append(dict(t=a / RATE * 1000, ms=(b - a) / RATE * 1000, db=20 * np.log10(rms) if rms else -999,
                        peak=int(np.abs(sig[a:b]).max()), hz=pitches(x)))
    return out


def best_shift(a, b, max_shift=RATE // 2):
    """The whole-sample shift s with b[i + s] == a[i] over the sounding part, if there is one."""
    ea, eb = events(a), events(b)
    if not ea or not eb:
        return None
    s = eb[0][0] - ea[0][0]
    if abs(s) > max_shift:
        return None
    n = min(len(a), len(b) - s) if s >= 0 else min(len(a) + s, len(b))
    if n <= 0:
        return None
    x = a[max(0, -s):max(0, -s) + n] if s < 0 else a[:n]
    y = b[s:s + n] if s >= 0 else b[:n]
    return s if np.array_equal(x, y) else None


def compare(name, a, b, verbose):
    n = max(len(a), len(b))
    pa, pb = np.pad(a, (0, n - len(a))), np.pad(b, (0, n - len(b)))
    d = np.abs(pa - pb)
    ndiff = int((d > 0).sum())
    lines = []
    if not ndiff:
        lines.append('samples: identical (%d, %.2f s)' % (n, n / RATE))
    else:
        s = best_shift(a, b)
        sh = ', but the web is the same shifted %+d samples (%+.2f ms)' % (s, s / RATE * 1000) if s is not None else ''
        rms = float(np.sqrt((d.astype(np.float64) ** 2).mean())) / 32768
        lines.append('samples: %d of %d differ, max %d, rms %.2e%s' % (ndiff, n, int(d.max()), rms, sh))
    ea, eb = describe(a), describe(b)
    worst = dict(t=0, ms=0, db=0, hz=0)
    rows = []
    for i in range(max(len(ea), len(eb))):
        x = ea[i] if i < len(ea) else None
        y = eb[i] if i < len(eb) else None
        if x and y:
            dt, dl, ddb = y['t'] - x['t'], y['ms'] - x['ms'], y['db'] - x['db']
            dhz = max([abs(p - q) for p, q in zip(x['hz'], y['hz'])] or [0]) if len(x['hz']) == len(y['hz']) else 999
            for k, v in (('t', dt), ('ms', dl), ('db', ddb), ('hz', dhz)):
                worst[k] = max(worst[k], abs(v))
            rows.append('  %8.1f %7.1f %6.1f %-22s | %8.1f %7.1f %6.1f %-22s | %+6.1f %+6.1f %+5.2f %5.1f' % (
                x['t'], x['ms'], x['db'], ' '.join('%g' % h for h in x['hz']), y['t'], y['ms'], y['db'],
                ' '.join('%g' % h for h in y['hz']), dt, dl, ddb, dhz))
        elif x:
            rows.append('  %8.1f %7.1f %6.1f %-22s | (web: nothing)' % (x['t'], x['ms'], x['db'], ' '.join('%g' % h for h in x['hz'])))
            worst['t'] = 1e9
        else:
            rows.append('  %8s %7s %6s %-22s | %8.1f %7.1f %6.1f %-22s  (hle: nothing)' % ('', '', '', '', y['t'], y['ms'], y['db'], ' '.join('%g' % h for h in y['hz'])))
            worst['t'] = 1e9
    lines.append('events: hle %d, web %d; worst onset %+.1f ms, length %.1f ms, level %.2f dB, pitch %.1f Hz' % (
        len(ea), len(eb), worst['t'], worst['ms'], worst['db'], worst['hz']) if worst['t'] < 1e9 else
        'events: hle %d, web %d; NOT PAIRED' % (len(ea), len(eb)))
    if verbose or worst['t'] >= 1e9:
        lines.append('  %8s %7s %6s %-22s | %8s %7s %6s %-22s | %6s %6s %5s %5s' % (
            'hle ms', 'len', 'dB', 'Hz', 'web ms', 'len', 'dB', 'Hz', 'dt', 'dlen', 'ddB', 'dHz'))
        lines += rows
    print('  %s' % name)
    for l in lines:
        print('    ' + l)
    return dict(name=name, identical=not ndiff, events=(len(ea), len(eb)), worst=worst)


def vib_report(flow):
    a, b = os.path.join(REFS, flow, 'vib.json'), os.path.join(WEB, flow, 'vib.json')
    if not os.path.exists(a):
        return
    va = json.load(open(a))
    vb = json.load(open(b)) if os.path.exists(b) else []
    print('  vibrator: hle %s' % ' '.join('%s@%d' % ('on' if on else 'off', t) for t, on in va))
    print('            web %s' % ' '.join('%s@%d' % ('on' if on else 'off', t) for t, on in vb))
    if len(va) == len(vb):
        print('            worst %d ms' % max([abs(x[0] - y[0]) for x, y in zip(va, vb) if x[1] == y[1]] or [0]))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    verbose = '-v' in sys.argv
    if not args:
        print(__doc__)
        return
    flows = sorted(d for d in os.listdir(REFS) if any(d == a or d.startswith(a) for a in args))
    out = {}
    for flow in flows:
        wavs = sorted(f[:-3] if f.endswith('.gz') else f for f in os.listdir(os.path.join(REFS, flow))
                      if f.endswith(('.wav', '.wav.gz')))
        if not wavs and not os.path.exists(os.path.join(REFS, flow, 'vib.json')):
            continue
        print(flow)
        for w in wavs:
            wp = os.path.join(WEB, flow, w)
            if not os.path.exists(wp):
                print('  %s: no web recording (flow.py web %s)' % (w, flow))
                continue
            out['%s/%s' % (flow, w)] = compare(w[:-4], read(os.path.join(REFS, flow, w)), read(wp), verbose)
        vib_report(flow)
    os.makedirs(WEB, exist_ok=True)
    with open(os.path.join(WEB, 'last-sound.json'), 'w') as f:
        json.dump(out, f, indent=1, default=float)


if __name__ == '__main__':
    main()
