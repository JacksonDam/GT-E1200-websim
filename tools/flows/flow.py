#!/usr/bin/env python3
"""Capture a flow on the genuine firmware (e1200-hle) and on the web build, then compare them.

A flow is a list of steps, written once and replayed identically on both sides, on the phone's
own time (ms since power-on). Both sides start at power-on; on the web, time only moves when the
flow moves it, so both are deterministic.

    key NAME [MS]          press, release MS later (default 120), then a 60 ms gap (e1200-hle's
                           `key`; names 0-9 star hash up down left right ok lsk rsk call end)
    down NAME / up NAME    press or release
    sleep MS               let time pass (`wait` is the same)
    shot NAME              the screen as NN-NAME.png: the panel's own pixels at 1x (no backlight),
                           plus the light then (NN-NAME.json: backlight step or off, panel on/asleep)
    light MS [STEP]        sample the light every STEP ms (default 10) for MS ms; the changes are
                           compared as a timeline (lights.json)
    frames start NAME / frames stop
                           every frame the phone sends the panel between the two, with its time
                           (shots/frames/{hle,web}/FLOW-NAME.raw + .txt); compare: tools/flows/anim.py
    frames all NAME        the same, with the firmware's partial windows too (a marquee's row, a
                           wait popup's turning icon), each as the whole panel after it; needs
                           e1200-hle's `frames all`
    call NUMBER / answer / hangup / busy on|off / sms NUMBER TEXT / signal N / network on|off
    report on|off|MS|status N   status reports
    smsudh HEX NUMBER TEXT an SMS with a user data header (its elements in HEX):
                           3C's SOS messages
    charger on|off / battery MV
                           the test network and the power supply (e1200-hle's commands; on the web
                           window.__e1200.net(verb, args))
    record start NAME / record stop
                           the sound between, 20 kHz mono (refs/hle/FLOW/NAME.wav.gz, e1200-hle's
                           `record start`; shots/flows/FLOW/NAME.wav); compare: tools/flows/sound.py
    vib MS [STEP]          sample the vibrator every STEP ms (default 10) for MS ms (vib.json)
    sound VERB ARGS        the web only: sound/index.ts directly (system/flow.ts), for sounds whose
                           screens are not built yet (play ID, stop, charger on, network busy, ...)
    dial NUMBER            the web only: the Dial key's press in a dialler holding NUMBER (apps/calls
                           dial), until the dialler is built; pair it with `hle: down call`
    hle: STEP / web: STEP  a step for one side only (no time may pass in it: keep `sleep` shared,
                           e.g. `hle: down lsk`, `sleep 120`, `hle: up lsk`)

Flows live in tools/flows/defs/<app>.py as FLOWS = {name: {'steps': '...', ...}}; options:
    'hle': [...]           extra e1200-hle arguments (e.g. ['--no-sim'])
    'web': '&sim=0'        the same for the web (URL parameters, system/qp.ts)
    'adn': [(name, number), ...]
                           contacts already on the SIM from record 1 (tools/flows/simcard.py:
                           e1200-hle starts on that card, the web with &adn=)

    python3 tools/flows/flow.py list
    python3 tools/flows/flow.py capture idle-        # e1200-hle -> refs/hle/<flow>/ (committed)
    python3 tools/flows/flow.py web idle-            # web build -> shots/flows/<flow>/
    python3 tools/flows/flow.py compare idle-        # per shot: RMSE and pixels > 8; diff sheets
    python3 tools/flows/flow.py check idle-          # web + compare

The fixed moment: power-on at Friday 15 June 2012, 10:08:00 (hle --rtc; web ?t=1008&d=2012-06-15),
a fresh run folder for every capture (e1200-hle --fresh), so captures are reproducible.

Polish (`--pl` with any verb: `capture --pl NAME`, `check --pl NAME`, `list --pl`): every flow with
shots runs again in Polish into its own references, refs/hle-pl/<flow>/ (web: shots/flows-pl/<flow>/,
frames as <flow>-pl-<name>: `anim.py FLOW-pl NAME`). The genuine phone gets a SIM whose language
preferences list Polish first (simcard.py), so Settings > Phone > Language's Automatic starts it in
Polish on the shipped flash; the web gets &lang=pl (Automatic, Polish in force). `record` steps are
left out (nothing heard depends on the language). A flow's own Polish options:
    'pl_steps': '...'      steps for Polish in place of 'steps' (a flow whose keys depend on English
                           text, or one without a SIM, which must switch the language itself)
    'pl_hle': [...], 'pl_web': '...'   options in place of 'hle' / 'web' (with pl_web the web gets
                           no &lang=pl of its own)
    'pl_skip': 'reason'    no Polish variant (flows without shots are skipped with "sound only")
"""
import glob, importlib.util, json, os, re, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(REPO, 'tools', 'fw'))
import hle  # noqa: E402

REFS = os.path.join(REPO, 'refs', 'hle')
WEB_OUT = os.path.join(REPO, 'shots', 'flows')
REFS_PL = os.path.join(REPO, 'refs', 'hle-pl')
WEB_OUT_PL = os.path.join(REPO, 'shots', 'flows-pl')
FRAMES_REF = os.path.join(REPO, 'shots', 'frames', 'hle')
FRAMES_WEB = os.path.join(REPO, 'shots', 'frames', 'web')
RUNS = os.path.join(hle.TMP, 'runs')
WEB_QUERY = '?flow=1&t=1008&s=0&d=2012-06-15'


def load_flows():
    flows = {}
    for path in sorted(glob.glob(os.path.join(HERE, 'defs', '*.py'))):
        spec = importlib.util.spec_from_file_location('flowdefs_' + os.path.basename(path)[:-3], path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        for name, f in getattr(mod, 'FLOWS', {}).items():
            if name in flows:
                raise SystemExit('flow %s defined twice' % name)
            f = dict(f)
            f['file'] = os.path.basename(path)
            flows[name] = f
    return flows


# A phone without a SIM has nothing to take Automatic's language from (English): its Polish variant
# chooses Polski in Settings > Phone > Language on both sides first, in place of the flow's first
# wait for the idle screen (lang-pl's keys) and puts the menu's focus back where it was, then goes on
# with the flow's steps.
PL_SWITCH = '''
        sleep 16000
        key lsk
        sleep 600
        key 9
        sleep 600
        key 4
        sleep 600
        key 1              # Language: with no SIM the list is on English, marked
        sleep 600
        key down
        sleep 300
        key lsk            # Save: Polski
        sleep 1000
        key end
        sleep 1000
        key lsk            # the menu's focus back on Messages (it keeps it for the session)
        sleep 600
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key end
        sleep 1000
'''


def pl_switch(steps):
    """PL_SWITCH in place of the flow's first step, its wait for the idle screen"""
    lines = steps.strip().splitlines()
    first = lines[0].split('#', 1)[0].split()
    assert first[0] == 'sleep' and int(first[1]) >= 16000, lines[0]
    return PL_SWITCH + '\n'.join(lines[1:]) + '\n'


def pl_skip(f):
    """why a flow has no Polish variant, or None"""
    if f.get('pl_skip'):
        return f['pl_skip']
    if not any(v == 'shot' for v, _ in expand(f.get('pl_steps', f['steps']))):
        return 'sound only'
    return None


def polish(flows):
    """the Polish variants (--pl) of the flows that have one"""
    out = {}
    for name, f in flows.items():
        if pl_skip(f):
            continue
        g = dict(f)
        steps = f.get('pl_steps', f['steps'])
        g['steps'] = '\n'.join(l for l in steps.splitlines()
                               if l.split('#', 1)[0].strip().split()[:1] != ['record'])
        g['hle'] = f.get('pl_hle', f.get('hle', []))
        nosim = '--no-sim' in g['hle']
        if nosim and 'pl_steps' not in f:
            g['steps'] = pl_switch(g['steps'])
        g['web'] = f['pl_web'] if 'pl_web' in f else f.get('web', '') + ('' if nosim else '&lang=pl')
        if not nosim:
            g['card_lang'] = 'pl'
        g['suffix'] = '-pl'
        out[name] = g
    return out


def expand(steps, side=None):
    """(verb, args) per step; with `side`, only that side's steps (`hle:` / `web:` prefixes, and
    `sound` is the web's only)."""
    out = []
    for raw in steps.strip().splitlines():
        line = raw.split('#', 1)[0].strip()
        if not line:
            continue
        only = None
        if line.startswith(('hle:', 'web:')):
            only, line = line[:3], line[4:].strip()
        verb, *args = line.split()
        if verb in ('sound', 'dial'):
            only = 'web'
        if side and only and only != side:
            continue
        if verb == 'wait':
            verb = 'sleep'
        if verb == 'sms':
            args = [args[0], line.split(None, 2)[2] if len(args) > 1 else '']
        if verb == 'smsudh':
            args = [args[0], args[1], line.split(None, 3)[3] if len(args) > 2 else '']
        out.append((verb, args))
    return out


def pick(flows, names):
    if not names:
        raise SystemExit('name at least one flow (or a prefix); `list` shows them')
    chosen = []
    for n in names:
        hits = [k for k in flows if k == n] or [k for k in flows if k.startswith(n)]
        if not hits:
            raise SystemExit('no flow matches %s' % n)
        chosen += [h for h in hits if h not in chosen]
    return chosen


def parse_status(s):
    """e1200-hle `status` -> {'light': step or None (off), 'lcd': 'on'|'asleep'|'off'}"""
    if s.startswith('power off'):
        return {'light': None, 'lcd': 'off'}
    m = re.search(r'backlight (?:off|\d+% \(step (\d+)\))', s)
    step = int(m.group(1)) if m and m.group(1) else None
    lcd = 'on' if 'lcd on' in s else 'asleep'
    return {'light': step, 'lcd': lcd, 'vib': 'vibrator on' in s}


# ---------------------------------------------------------------- the two drivers

class HleSide:
    name = 'hle'

    def __init__(self, flow_name, f):
        run_dir = os.path.join(RUNS, flow_name + f.get('suffix', ''))
        card = bool(f.get('adn') or f.get('card_lang'))
        if card:
            import simcard
            simcard.write_card(hle, run_dir, f.get('adn', []), f.get('card_lang'))
        self.ph = hle.Phone(run_dir, extra=f.get('hle', []), fresh=not card)

    def __enter__(self):
        self.ph.__enter__()
        return self

    def __exit__(self, *a):
        self.ph.__exit__(*a)

    def key(self, verb, args):
        if verb == 'key':
            self.ph.cmd('key %s %s' % (args[0], args[1] if len(args) > 1 else '120'))
        else:
            self.ph.cmd('%s %s' % (verb, args[0]))

    def sleep(self, ms):
        self.ph.cmd('sleep %d' % ms)

    def shot(self, path):
        self.ph.cmd('shot %s 1 raw' % path)
        return parse_status(self.ph.cmd('status'))

    def light(self):
        return parse_status(self.ph.cmd('status'))

    def frames(self, start, path=None, every=False):
        self.ph.cmd(('frames %s %s' % ('all' if every else 'start', path)) if start else 'frames stop')

    def net(self, verb, args):
        self.ph.cmd(' '.join([verb] + args))

    def record(self, start, path=None):
        """e1200-hle's recorder; the reference is kept gzipped (NAME.wav.gz), a third of the size"""
        if start:
            self.rec_path = path
            self.ph.cmd('record start %s' % path)
        else:
            import gzip
            self.ph.cmd('record stop')
            with open(self.rec_path, 'rb') as f, gzip.open(self.rec_path + '.gz', 'wb', 9) as g:
                g.write(f.read())
            os.unlink(self.rec_path)


class WebSide:
    name = 'web'

    def __init__(self, flow_name, f):
        sys.path.insert(0, HERE)
        from cdp import Chrome
        base = os.environ.get('FLOWS_WEB_BASE', REPO)
        q = f.get('web', '')
        if f.get('adn'):
            import simcard
            q += simcard.web_param(f['adn'])
        self.c = Chrome('file://%s/index.html%s%s' % (base, WEB_QUERY, q), width=400, height=800)
        self.frames_path = None

    def __enter__(self):
        self.c.__enter__()
        for _ in range(100):
            if self.c.evaluate('return !!window.__e1200'):
                break
            time.sleep(0.05)
        else:
            raise SystemExit('web: no window.__e1200 (did the build run?)')
        return self

    def __exit__(self, *a):
        self.c.__exit__(*a)

    def ev(self, js):
        return self.c.evaluate(js)

    def key(self, verb, args):
        name = json.dumps(args[0])
        if verb == 'key':
            ms = int(args[1]) if len(args) > 1 else 120
            self.ev('__e1200.key(%s, true); __e1200.advance(%d); __e1200.key(%s, false); __e1200.advance(60); return 1;'
                    % (name, max(ms, 1), name))
        else:
            self.ev('__e1200.key(%s, %s); return 1;' % (name, 'true' if verb == 'down' else 'false'))

    def sleep(self, ms):
        self.ev('__e1200.advance(%d); return 1;' % ms)

    def shot(self, path):
        from PIL import Image
        import base64
        r = self.ev('return __e1200.shot();')
        Image.frombytes('RGB', (128, 128), base64.b64decode(r['rgb'])).save(path)
        return r['state']

    def light(self):
        return self.ev('return __e1200.state();')

    def frames(self, start, path=None, every=False):
        if start:   # the web records every picture it paints either way
            self.frames_path = path
            self.ev('__e1200.framesStart(); return 1;')
        else:
            import base64
            r = self.ev('return __e1200.framesStop();')
            with open(self.frames_path, 'wb') as f, open(self.frames_path + '.txt', 'w') as idx:
                for i, (t, rgb) in enumerate(r):
                    f.write(base64.b64decode(rgb))
                    idx.write('%d %d\n' % (i, int(round(t * 1e6))))

    def net(self, verb, args):
        self.ev('__e1200.net(%s, %s); return 1;' % (json.dumps(verb), json.dumps(args)))

    def record(self, start, path=None):
        if start:
            self.rec_path = path
            self.ev('__e1200.recordStart(); return 1;')
        else:
            import base64, wave
            pcm = base64.b64decode(self.ev('return __e1200.recordStop();'))
            with wave.open(self.rec_path, 'wb') as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(20000)
                w.writeframes(pcm)

    def sound(self, args):
        self.ev('__e1200.sound(%s, %s); return 1;' % (json.dumps(args[0]), json.dumps(args[1:])))

    def dial(self, args):
        self.ev('__e1200.dial(%s); return 1;' % json.dumps(args[0]))


def run(side, name, f, out):
    """Replay a flow's steps on one side; shots into `out`."""
    if os.path.exists(out):
        shutil.rmtree(out)
    os.makedirs(out)
    frames_dir = FRAMES_REF if side.name == 'hle' else FRAMES_WEB
    name += f.get('suffix', '')
    n, lights, vibs, t = 0, [], [], 0
    for verb, args in expand(f['steps'], side.name):
        if verb == 'shot':
            n += 1
            base = os.path.join(out, '%02d-%s' % (n, args[0]))
            st = side.shot(base + '.png')
            st['t'] = t
            with open(base + '.json', 'w') as fp:
                json.dump(st, fp)
        elif verb in ('key', 'down', 'up'):
            side.key(verb, args)
            t += (int(args[1]) if len(args) > 1 else 120) + 60 if verb == 'key' else 0
        elif verb == 'sleep':
            side.sleep(int(args[0]))
            t += int(args[0])
        elif verb == 'light':
            ms, step = int(args[0]), int(args[1]) if len(args) > 1 else 10
            last = None
            for _ in range(0, ms, step):
                side.sleep(step)
                t += step
                st = side.light()
                cur = (st['light'], st['lcd'])
                if cur != last:
                    lights.append([t, st['light'], st['lcd']])
                    last = cur
        elif verb == 'frames':
            if args[0] in ('start', 'all'):
                os.makedirs(frames_dir, exist_ok=True)
                side.frames(True, os.path.join(frames_dir, '%s-%s.raw' % (name, args[1])), args[0] == 'all')
            else:
                side.frames(False)
        elif verb in ('call', 'answer', 'hangup', 'busy', 'sms', 'smsudh', 'signal', 'network', 'charger', 'battery', 'report'):
            side.net(verb, args)
        elif verb == 'record':
            if args[0] == 'start':
                side.record(True, os.path.join(out, '%s.wav' % args[1]))
            else:
                side.record(False)
        elif verb == 'vib':
            ms, step = int(args[0]), int(args[1]) if len(args) > 1 else 10
            for _ in range(0, ms, step):
                side.sleep(step)
                t += step
                on = bool(side.light().get('vib'))
                if not vibs or vibs[-1][1] != on:
                    vibs.append([t, on])
        elif verb == 'sound':
            side.sound(args)
        elif verb == 'dial':
            side.dial(args)
        else:
            raise SystemExit('unknown step %s' % verb)
    with open(os.path.join(out, 'lights.json'), 'w') as fp:
        json.dump(lights, fp)
    if vibs:
        with open(os.path.join(out, 'vib.json'), 'w') as fp:
            json.dump(vibs, fp)
    return n


def capture(flows, names):
    for name in names:
        t0 = time.time()
        with HleSide(name, flows[name]) as side:
            n = run(side, name, flows[name], os.path.join(REFS, name))
        print('%-28s %d shots  %.1f s' % (name, n, time.time() - t0))


def web(flows, names):
    for name in names:
        with WebSide(name, flows[name]) as side:
            n = run(side, name, flows[name], os.path.join(WEB_OUT, name))
        print('%-28s %d shots (web)' % (name, n))


# ---------------------------------------------------------------- comparison

def metrics(a, b):
    import numpy as np
    d = np.abs(a.astype(int) - b.astype(int))
    rmse = float(np.sqrt((d.astype(float) ** 2).mean()))
    over = int((d.max(axis=-1) > 8).sum())
    return rmse, over


def settle_states(seq, min_ms=10):
    """Light transitions [t, step, lcd] with states that last under min_ms dropped (e1200-hle
    passes through e.g. "asleep, still dim" for a few ms between dim and off)."""
    out = []
    for i, (t, step, lcd) in enumerate(seq):
        nxt = seq[i + 1][0] if i + 1 < len(seq) else None
        if nxt is not None and nxt - t < min_ms:
            continue
        if out and (out[-1][1], out[-1][2]) == (step, lcd):
            continue
        out.append([t, step, lcd])
    return out


def light_report(a, b):
    """Pair the two light timelines by state, in order, and give each change's time difference.
    The emulator's own times move by up to ~12 ms with how densely a script polls it (events
    fire on the kernel's 9.23 ms tick, and the host's slices end at the poll times), so a
    difference within 12 ms is "same"."""
    a, b = settle_states(a), settle_states(b)
    lines, worst, j, ok = [], 0, 0, True
    for t, step, lcd in a:
        k = j
        while k < len(b) and (b[k][1], b[k][2]) != (step, lcd):
            k += 1
        if k == len(b):
            lines.append('    hle %6d %-12s web: never' % (t, '%s/%s' % (step, lcd)))
            ok = False
            continue
        d = b[k][0] - t
        worst = max(worst, abs(d))
        if abs(d) > 12:
            ok = False
        lines.append('    hle %6d %-12s web %6d  %+d ms' % (t, '%s/%s' % (step, lcd), b[k][0], d))
        j = k + 1
    extra = b[j:]
    for t, step, lcd in extra:
        lines.append('    web only %6d %s/%s' % (t, step, lcd))
        ok = False
    head = 'light timeline: %s (%d changes, worst %d ms)' % ('same within 12 ms' if ok else 'DIFFERS', len(a), worst)
    return [head] + (lines if not ok or os.environ.get('FLOWS_VERBOSE') else [])


def compare(flows, names, quiet=False):
    import numpy as np
    from PIL import Image
    results = {}
    os.makedirs(WEB_OUT, exist_ok=True)
    for name in names:
        ref_dir, web_dir = os.path.join(REFS, name), os.path.join(WEB_OUT, name)
        refs = sorted(glob.glob(os.path.join(ref_dir, '*.png')))
        if not refs:
            if not glob.glob(os.path.join(ref_dir, '*.wav.gz')):   # sound only: tools/flows/sound.py
                print('%s: no reference captures (run capture first)' % name)
            continue
        rows, sheet = [], []
        for rp in refs:
            shot = os.path.basename(rp)
            wp = os.path.join(web_dir, shot)
            if not os.path.exists(wp):
                rows.append((shot, None, None))
                continue
            ref = np.asarray(Image.open(rp).convert('RGB'))
            ours = np.asarray(Image.open(wp).convert('RGB'))
            m = metrics(ref, ours)
            rs = json.load(open(rp[:-4] + '.json'))
            ws = json.load(open(wp[:-4] + '.json'))
            light = 'ok' if (rs['light'], rs['lcd']) == (ws['light'], ws['lcd']) else \
                'hle %s/%s web %s/%s' % (rs['light'], rs['lcd'], ws['light'], ws['lcd'])
            rows.append((shot, m, light))
            dmax = np.abs(ref.astype(int) - ours.astype(int)).max(axis=2)
            heat = np.zeros(ref.shape, np.uint8)
            heat[..., 0] = np.clip(dmax * 4, 0, 255)
            heat[..., 1] = np.where(dmax > 8, 0, ref.mean(axis=2) * 0.35).astype(np.uint8)
            heat[..., 2] = heat[..., 1]
            gap = np.full((128, 4, 3), 60, np.uint8)
            sheet.append(np.concatenate([ref, gap, ours, gap, heat], axis=1))
        lr, lw = os.path.join(ref_dir, 'lights.json'), os.path.join(web_dir, 'lights.json')
        lights = None
        if os.path.exists(lr) and os.path.exists(lw):
            a, b = json.load(open(lr)), json.load(open(lw))
            if a or b:
                lights = (a, b)
        results[name] = rows
        if sheet:
            big = np.concatenate([np.concatenate([s, np.full((4, s.shape[1], 3), 60, np.uint8)]) for s in sheet])
            Image.fromarray(big).resize((big.shape[1] * 2, big.shape[0] * 2), Image.NEAREST).save(
                os.path.join(WEB_OUT, name + '.diff.png'))
        if not quiet:
            print('\n%s' % name)
            print('  %-26s %8s %8s   %s' % ('shot', 'rmse', '>8 px', 'light'))
            for shot, m, light in rows:
                if m is None:
                    print('  %-26s   (no web shot)' % shot)
                else:
                    print('  %-26s %8.2f %8d   %s' % (shot, m[0], m[1], light))
            if lights:
                for line in light_report(*lights):
                    print('  ' + line)
            print('  sheet: %s' % os.path.join(WEB_OUT, name + '.diff.png'))
    with open(os.path.join(WEB_OUT, 'last-compare.json'), 'w') as fp:
        json.dump(results, fp, indent=1)
    return results


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    global REFS, WEB_OUT
    flows = load_flows()
    args = [a for a in sys.argv[1:] if a != '--pl']
    verb, names = args[0], args[1:]
    if '--pl' in sys.argv:
        if verb == 'list':
            for k, f in flows.items():
                if pl_skip(f):
                    print('%-28s  -- no Polish variant: %s' % (k, pl_skip(f)))
        flows = polish(flows)
        REFS, WEB_OUT = REFS_PL, WEB_OUT_PL
    if verb == 'list':
        for k, f in flows.items():
            shots = sum(1 for v, _ in expand(f['steps']) if v == 'shot')
            print('%-28s %2d shots  (%s)' % (k, shots, f['file']))
    elif verb == 'capture':
        capture(flows, pick(flows, names))
    elif verb == 'web':
        web(flows, pick(flows, names))
    elif verb == 'compare':
        compare(flows, pick(flows, names))
    elif verb == 'check':
        chosen = pick(flows, names)
        web(flows, chosen)
        compare(flows, chosen)
    else:
        print(__doc__)


if __name__ == '__main__':
    main()
