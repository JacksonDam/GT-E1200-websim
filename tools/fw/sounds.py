#!/usr/bin/env python3
"""The phone's melodies and alerts, as the firmware hands them to the DSP.

    python3 tools/fw/sounds.py mids DIR     # the MIDI files: /a/sounds/default and the .cla's tables
    python3 tools/fw/sounds.py capture      # let e1200-hle play every sound -> assets/sounds/sounds.js
    python3 tools/fw/sounds.py capture-game # Super Jewel Quest's six, added to sounds.js (the rest kept)
    python3 tools/fw/sounds.py capture-sos  # the SOS message's alert (3C), added the same way
    python3 tools/fw/sounds.py list         # what assets/sounds/sounds.js holds

How the phone plays a melody (e1200-hle doc/DESIGN.md 13.5): Sonivox EAS runs on the MCU and hands
the DSP one frame every 6.4 ms (128 samples at 20 kHz): 20-byte note-on and 18-byte update records
of its FM voices (operator gains, pitches in cents, the voice gain) and 128 samples of its own
wavetable voices. The DSP's synthesiser is not in the image; e1200-hle stands in for it
(src/devices/sound.cpp). So the web needs that frame stream, and only the firmware's EAS can make
it: this tool lets the firmware play each sound on e1200-hle and records the frames it hands over
(E1200_DSP_DUMP, an e1200-hle debugging aid), as images.py runs the firmware's own image decoder.
app/src/sound/dsp.ts, a port of the stand-in, renders them.

Where the sounds are:
- the nine melodies are the files in /a/sounds/default (partition "a", tfs.py);
- a table of 30 pointers at 0x307F58 in the .cla lists the built-in MIDI files (one entry is 0).
  Which entry plays when was found with E1200_WATCH_READS on their bytes: 1 the alarm, 4 the call
  connect tone, 5 the call end tone, 8 an info popup (Keypad locked, Keypad unlocked, Saved), 9 an
  error popup (Insert SIM card, Nothing selected), 12 the Normal profile's activation, 26-29
  Message tone 1-4, 0 an SOS message received (wave 3C: capture-sos). Not seen played yet: 2, 3, 6, 7,
  10, 11, 13-24.
  A second table at 0x30B5B4 holds six more (the game's, not played here).

`capture` plays, in one run of e1200-hle (fresh phone, the flows' fixed moment):
- alarm 1 set to 10:09, ringing one minute after power-on, confirmed after its first pass;
- Profiles > Normal > Options > Edit > Call ringtone: each melody's preview (the list plays the
  melody under the cursor once, from about 0.5 s after the key);
- the Message alert tone list's previews of Message tone 2, 3, 4, 1;
- a call to 5550003 (the connect tone when the far end alerts), hung up by the far end (the call
  end tone); `#` held twice (Silent: the vibrator; Normal: its sound); `*` held (the info popup's
  sound), `*` held again; Settings > Reset with nothing ticked (the error popup's sound); a call
  from 5550004 left
  ringing for two passes of the ringtone (the loop's restart); an SMS (Message tone 1 again).
Each sound is its first frame stream from the empty frame of the mode switch that starts it to
the frame before the next one. The capture also prints what the web models from it: the restart
gap of a looping sound, the three empty frames after a stop, the vibrator's runs.

The encoding in sounds.js (base64 of raw deflate), per frame:
  u8 note-ons, then per note-on u8 slot + the 20-byte record;
  u32 update mask, then per set bit (low first) the 18-byte record as nine u16 differences from
  that slot's previous update record (mod 65536);
  u8 PCM chunks (bit 0: +0x7D4, bit 1: +0x8D4; omitted when all zero), then per chunk 128 u16
  differences from the chunk's previous sample (mod 65536, across frames).
"""
import base64, json, os, re, struct, subprocess, sys, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, 'assets', 'sounds', 'sounds.js')
TMP = os.path.join(hle.TMP, 'sounds')

# ---------------------------------------------------------------- the MIDI files

CLA_TABLE, CLA_COUNT = 0x307F58, 30
GAME_TABLE, GAME_COUNT = 0x30B5B4, 6
# the .cla table entries whose use was seen (E1200_WATCH_READS on their bytes)
CLA_USE = {0: 'sos', 1: 'alarm', 4: 'connect', 5: 'callend', 8: 'info', 9: 'error', 12: 'normal', 26: 'msg1', 27: 'msg2',
           28: 'msg3', 29: 'msg4'}


def smf_len(b, o):
    """Length of the standard MIDI file at b[o:] from its chunk headers."""
    assert b[o:o + 4] == b'MThd'
    p = o + 8 + struct.unpack('>I', b[o + 4:o + 8])[0]
    ntr = struct.unpack('>H', b[o + 10:o + 12])[0]
    for _ in range(ntr):
        assert b[p:p + 4] == b'MTrk', hex(p)
        p += 8 + struct.unpack('>I', b[p + 4:p + 8])[0]
    return p - o


def cla_mids():
    c = hle.cla()
    out = {}
    for table, n, tag in ((CLA_TABLE, CLA_COUNT, 'cla'), (GAME_TABLE, GAME_COUNT, 'game')):
        for i in range(n):
            a = struct.unpack_from('<I', c, table + 4 * i)[0]
            if a and c[a:a + 4] == b'MThd':
                out['%s%02d' % (tag, i)] = (a, c[a:a + smf_len(c, a)])
    return out


def file_mids():
    import tfs
    t = hle.tfi()
    es = tfs.entries(t)
    tfs.tree(es, t)
    return {e['path']: tfs.data(e, t) for e in es if not e['dir'] and e.get('path', '').startswith('/a/sounds/')}


def mids(d):
    os.makedirs(d, exist_ok=True)
    for path, data in file_mids().items():
        open(os.path.join(d, os.path.basename(path)), 'wb').write(data)
        print('%-44s %5d bytes' % (path, len(data)))
    for name, (a, data) in cla_mids().items():
        use = CLA_USE.get(int(name[3:])) if name.startswith('cla') else None
        fn = '%s_%06x%s.mid' % (name, a, '_' + use if use else '')
        open(os.path.join(d, fn), 'wb').write(data)
        print('%-44s %5d bytes' % (fn, len(data)))

# ---------------------------------------------------------------- the DSP dump

REC = 16 + 0x700 + 0x10
B = 0x7D0   # the dump's first shared-memory byte


def ticks(path):
    """[(ns, took, shm bytes 0x7D0-0xECF, tone bytes 0x5B0-0x5BF)]; took 1 frame, 2 empty frame, 0 none"""
    d = open(path, 'rb').read()
    out = []
    for i in range(0, len(d) - REC + 1, REC):
        at, took = struct.unpack_from('<QI', d, i)
        out.append((at, took, d[i + 16:i + 16 + 0x700], d[i + 16 + 0x700:i + REC]))
    return out


def frame(shm):
    g = lambda off, fmt: struct.unpack_from(fmt, shm, off - B)
    flag, = g(0x9D6, '<H')
    m0, m1 = g(0x9E4, '<II')
    notes = [(k, shm[0x9EC + 20 * k - B:0x9EC + 20 * k - B + 20]) for k in range(32) if m0 >> k & 1]
    ups = [(k, g(0xC6C + 18 * k, '<9H')) for k in range(32) if m1 >> k & 1]
    pcm = [g(0x7D4, '<128h') if flag & 0x4000 else None, g(0x8D4, '<128h') if flag & 0x2000 else None]
    return dict(m1=m1, notes=notes, ups=ups, pcm=pcm)


def streams(path):
    """Each sound: the frames from an empty frame (a mode switch) to the next, with their times."""
    out, cur = [], None
    for at, took, shm, _ in ticks(path):
        if took == 2:
            cur = dict(start=at, frames=[], times=[])
            out.append(cur)
        elif took == 1 and cur is not None:
            cur['frames'].append(frame(shm))
            cur['times'].append(at)
    return out


def encode(frames):
    out = bytearray()
    prev_up = {}
    prev_pcm = [0, 0]
    for f in frames:
        out.append(len(f['notes']))
        for k, rec in f['notes']:
            out.append(k)
            out += rec
        out += struct.pack('<I', f['m1'])
        for k, u in f['ups']:
            p = prev_up.get(k, (0,) * 9)
            out += struct.pack('<9H', *[(a - b) & 0xFFFF for a, b in zip(u, p)])
            prev_up[k] = u
        chunks = list(f['pcm'])
        if chunks[1] is None and chunks[0] is not None and not any(chunks[0]):
            chunks[0] = None   # adding zeros changes nothing (with a second chunk it would halve it)
        out.append((chunks[0] is not None) | (chunks[1] is not None) << 1)
        for j, c in enumerate(chunks):
            if c is None:
                continue
            for s in c:
                out += struct.pack('<H', (s - prev_pcm[j]) & 0xFFFF)
                prev_pcm[j] = s
    return bytes(out)


def silent_tail(frames):
    """How many frames at the end carry no note-on, no update and no PCM (a stop's tail)."""
    n = 0
    for f in reversed(frames):
        if f['notes'] or f['ups'] or any(c is not None and any(c) for c in f['pcm']):
            break
        n += 1
    return n

# ---------------------------------------------------------------- the capture

MELODIES = ['Tripping', 'Twinkling bell', 'Basic bell', 'Basic tone', 'Calm tone', 'Chiming tone',
            'Elegant arrival', 'Mirage tone', 'Over_the_horizon']   # the list's order after the default


def sound_id(name):
    return name.lower().replace('_', '-').replace(' ', '-')


def run_capture():
    os.makedirs(TMP, exist_ok=True)
    dump = os.path.join(TMP, 'dsp.bin')
    if os.path.exists(dump):
        os.unlink(dump)
    os.environ['E1200_DSP_DUMP'] = dump
    marks = []   # (time s, label): a sound started after this mark belongs to it
    with hle.Phone(os.path.join(TMP, 'run'), secs=600, extra=['--audio-wav', os.path.join(TMP, 'all.wav')]) as ph:
        now = lambda: float(ph.cmd('time'))
        mark = lambda label: marks.append((now(), label))

        def k(key, wait=700, hold=120):
            ph.cmd('key %s %d' % (key, hold))
            ph.cmd('sleep %d' % wait)
        ph.cmd('sleep 16000')
        # alarm 1 at 10:09, one minute after power-on; End keeps the light on until it rings
        for key in ['lsk', '8', 'ok']:
            k(key, 900)
        k('right', 500)
        k('down', 500)
        for d in '1009':
            k(d, 150)
        k('lsk', 2500)
        k('end', 1000)
        while now() < 50:
            k('end', 8000)
        mark('alarm')
        ph.cmd('sleep %d' % int((64.5 - now()) * 1000))
        mark('-')
        k('lsk', 2000)   # Confirm
        k('end', 1000)
        # the Call ringtone list (it opens on the default, Over_the_horizon)
        for key in ['lsk', '9', '1', 'lsk', '2']:
            k(key, 900)
        k('down', 400)
        k('ok', 1500)
        for name in MELODIES:
            mark(sound_id(name))
            k('down', 14000)
        mark('-')
        k('rsk', 900)
        # the Message alert tone list (it opens on Message tone 1)
        k('down', 400)
        k('down', 400)
        k('ok', 1500)
        for n in (2, 3, 4, 1):
            mark('msg%d' % n)
            k('down', 5000)
        mark('-')
        k('rsk', 900)
        k('end', 1500)
        # a call: the connect tone when the far end alerts, the end tone when it hangs up
        for d in '5550003':
            k(d, 150)
        ph.cmd('sleep 1000')
        mark('connect')
        k('call', 6000)
        mark('callend')
        ph.cmd('hangup')
        ph.cmd('sleep 4000')
        mark('-')
        k('end', 1500)
        # Silent and back to Normal
        k('hash', 4000, hold=1500)
        mark('normal')
        k('hash', 4000, hold=1500)
        mark('info')
        k('star', 3000, hold=1500)
        mark('-')
        k('star', 3000, hold=1500)
        for key in ['lsk', '9', '9']:
            k(key, 900)
        mark('error')
        k('lsk', 2500)
        mark('-')
        k('end', 1500)
        # a call left ringing: the ringtone's restart
        mark('ring')
        ph.cmd('call 5550004')
        ph.cmd('sleep 30000')
        ph.cmd('hangup')
        ph.cmd('sleep 4000')
        mark('-')
        k('end', 1500)
        mark('sms')
        ph.cmd('sms 5550003 Hello')
        ph.cmd('sleep 8000')
        mark('-')
    log = open(os.path.join(TMP, 'run.log')).read()
    if not os.path.exists(dump) or not os.path.getsize(dump):
        raise SystemExit('no DSP dump: this e1200-hle has no E1200_DSP_DUMP (set E1200_HLE to a build that has it)')
    return dump, marks, log


def label_streams(ss, marks):
    out = {}
    for s in ss:
        t = s['start'] / 1e9
        label = None
        for mt, ml in marks:
            if mt <= t:
                label = ml
        out.setdefault(label, []).append(s)
    return out


def capture():
    dump, marks, log = run_capture()
    ss = streams(dump)
    by = label_streams(ss, marks)
    files = {sound_id(os.path.basename(p)[:-4]): (p, d) for p, d in file_mids().items()}
    sounds = {}
    print('%-18s %6s %8s %6s %6s %6s %8s  %s' % ('sound', 'frames', 'seconds', 'notes', 'pcm', 'quiet', 'bytes', 'source'))
    order = [sound_id(n) for n in MELODIES] + ['msg1', 'msg2', 'msg3', 'msg4', 'alarm', 'connect', 'callend', 'normal',
                                               'info', 'error']
    src = {v: 'cla table entry %d' % k for k, v in CLA_USE.items()}
    for sid in order:
        got = by.get(sid)
        if not got:
            raise SystemExit('no sound captured for %s' % sid)
        s = got[0]
        fr = s['frames']
        nxt = min([mt for mt, _ in marks if mt > s['start'] / 1e9] or [1e9])
        if s['times'][-1] / 1e9 > nxt - 0.05:
            raise SystemExit('%s was still playing at the next step' % sid)
        data = zlib.compress(encode(fr), 9)[2:-4]   # raw deflate
        pcm = sum(1 for f in fr if any(c is not None and any(c) for c in f['pcm']))
        source = files[sid][0] if sid in files else src[sid]
        name = os.path.basename(source) if sid in files else {
            'msg1': 'Message tone 1', 'msg2': 'Message tone 2', 'msg3': 'Message tone 3', 'msg4': 'Message tone 4',
            'alarm': 'Alarm', 'connect': 'Call connect tone', 'callend': 'Call end tone', 'normal': 'Normal profile',
            'info': 'Info popup', 'error': 'Error popup'}[sid]
        sounds[sid] = dict(name=name, source=source, frames=len(fr), data=base64.b64encode(data).decode())
        print('%-18s %6d %8.3f %6d %6d %6d %8d  %s' % (sid, len(fr), len(fr) * 0.0064, sum(len(f['notes']) for f in fr), pcm,
                                                       silent_tail(fr), len(data), source))
    # facts the web models
    ring = by.get('ring', [])
    gaps = [round((b['start'] - a['times'][-1]) / 6.4e6, 2) for a, b in zip(ring, ring[1:])]
    alarm = by.get('alarm', [])
    agaps = [round((b['start'] - a['times'][-1]) / 6.4e6, 2) for a, b in zip(alarm, alarm[1:])]
    print('restart gap, last frame to the next empty frame, in 6.4 ms ticks: ringtone %s, alarm %s' % (gaps, agaps))
    tails = [silent_tail(s['frames']) for s in ring[-1:] + alarm[-1:]]
    print('empty frames after a stop:', tails)
    same = [all(encode([f]) == encode([g]) for f, g in zip(ring[0]['frames'], sounds_frames)) for sounds_frames in
            [by[sound_id('Over_the_horizon')][0]['frames']]] if ring else []
    print('first ringtone pass identical to the preview:', same)
    sms = by.get('sms', [])
    if sms:
        print('the SMS alert is Message tone 1:', encode(sms[0]['frames']) == encode(by['msg1'][0]['frames']))
    print('vibrator:', re.findall(r'vibrator (on|off) at ([\d.]+) s', log))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    doc = {'version': 1, 'rate': 20000, 'frame': 128, 'sounds': sounds}
    with open(OUT, 'w') as f:
        f.write('/* The phone\'s melodies and alerts as the firmware\'s Sonivox EAS hands them to the DSP,\n'
                '   recorded on e1200-hle by tools/fw/sounds.py (never edited by hand). */\n')
        f.write('window.E1200_SOUNDS = ')
        json.dump(doc, f, separators=(',', ':'))
        f.write(';\n')
    print('wrote %s (%d bytes)' % (OUT, os.path.getsize(OUT)))


def listing():
    txt = open(OUT).read()
    doc = json.loads(txt[txt.index('=') + 1:].rstrip().rstrip(';'))
    for sid, s in doc['sounds'].items():
        print('%-18s %6d frames %7.3f s  %s' % (sid, s['frames'], s['frames'] * 0.0064, s['source']))


# ---------------------------------------------------------------- the game's six (capture-game)

GAME_SOUNDS = {   # what plays them (app/src/apps/game/logic.ts) and their files' lengths
    'game0': ('a level cleared', 3.0),
    'game1': ('a match', 0.34),
    'game2': ('a jewel picked, a row coming in, the board settled, the hint', 0.25),
    'game3': ('the time run out', 2.8),
    'game4': ('the title music, looping', 17.5),
    'game5': ('a hammer, no move left', 0.3),
}


def run_capture_game():
    """Let Super Jewel Quest play its six sounds on e1200-hle: the title music (20 s in the menu),
    level 1 played to its end by the flows' planned moves (tools/flows/defs/game/level1.txt:
    the first pick, the first match), the level's end, a hammer on level 2, then level 2 left
    alone until its time runs out (6.2 minutes)."""
    os.makedirs(TMP, exist_ok=True)
    dump = os.path.join(TMP, 'game-dsp.bin')
    if os.path.exists(dump):
        os.unlink(dump)
    os.environ['E1200_DSP_DUMP'] = dump
    plan = open(os.path.join(REPO, 'tools', 'flows', 'defs', 'game', 'level1.txt')).read().split('\n')
    marks = []
    with hle.Phone(os.path.join(TMP, 'game-run'), secs=900) as ph:
        now = lambda: float(ph.cmd('time'))
        mark = lambda label: marks.append((now(), label))
        ph.cmd('sleep 16000')
        ph.cmd('key lsk 120')
        ph.cmd('sleep 1000')
        mark('game4')
        ph.cmd('key 4 120')
        ph.cmd('sleep 21000')
        ph.cmd('key ok 120')      # NEW GAME
        ph.cmd('sleep 4500')
        picked = matched = False
        for line in plan:
            line = line.strip()
            if not line or line.startswith('shot'):
                continue
            verb, *args = line.split()
            if verb == 'key':
                if args[0] == 'ok' and not picked:
                    mark('game2')
                    picked = True
                elif picked and not matched and args[0] in ('up', 'down', 'left', 'right'):
                    mark('game1')
                    matched = True
                ph.cmd('key %s 120' % args[0])
            elif verb == 'sleep':
                ph.cmd('sleep %s' % args[0])
        mark('game0')
        ph.cmd('sleep 4000')
        ph.cmd('key ok 120')      # PRESS [OK] KEY: level 2
        ph.cmd('sleep 5000')
        ph.cmd('key 7 120')
        mark('game5')
        ph.cmd('key ok 120')
        ph.cmd('sleep 3000')
        mark('game3')
        ph.cmd('sleep 380000')
    if not os.path.exists(dump) or not os.path.getsize(dump):
        raise SystemExit('no DSP dump: this e1200-hle has no E1200_DSP_DUMP (set E1200_HLE to a build that has it)')
    json.dump(marks, open(dump + '.marks.json', 'w'))
    return dump, marks


def capture_game():
    """the six game sounds into assets/sounds/sounds.js, the other sounds left as they are"""
    dump = os.path.join(TMP, 'game-dsp.bin')
    if '--reuse' in sys.argv and os.path.exists(dump + '.marks.json'):
        marks = json.load(open(dump + '.marks.json'))
    else:
        dump, marks = run_capture_game()
    ss = streams(dump)
    txt = open(OUT).read()
    doc = json.loads(txt[txt.index('=') + 1:].rstrip().rstrip(';'))
    print('%-8s %6s %8s %6s %8s  %s' % ('sound', 'frames', 'seconds', 'notes', 'bytes', 'played by'))
    for sid, (what, secs) in GAME_SOUNDS.items():
        # the first stream after the sound's mark (the level's end and the time running out:
        # the first one about as long as their files, the hints' sounds come first)
        mt = [t for t, l in marks if l == sid][0]
        got = None
        for st in ss:
            if st['start'] / 1e9 < mt:
                continue
            n = len(st['frames']) - silent_tail(st['frames'])
            if secs < 1 or abs(n * 0.0064 - secs) < 0.25 * secs:
                got = st
                break
        if got is None:
            raise SystemExit('no stream for %s after %.3f s' % (sid, mt))
        fr = got['frames']
        data = zlib.compress(encode(fr), 9)[2:-4]
        doc['sounds'][sid] = dict(name='Super Jewel Quest: ' + what, source='game table entry %s (0x30B5B4)' % sid[4:],
                                  frames=len(fr), data=base64.b64encode(data).decode())
        print('%-8s %6d %8.3f %6d %8d  %s (stream from %.4f s)' % (sid, len(fr), len(fr) * 0.0064,
                                                               sum(len(f['notes']) for f in fr), len(data), what,
                                                               got['start'] / 1e9))
    title = [st for st in ss if st['start'] / 1e9 >= [t for t, l in marks if l == 'game4'][0]][:3]
    gaps = [round((b['start'] - a['times'][-1]) / 6.4e6, 2) for a, b in zip(title, title[1:])]
    print('title music: stream starts %s; gaps last frame -> next empty frame (6.4 ms ticks) %s' % (
        ['%.4f' % (t['start'] / 1e9) for t in title], gaps))
    with open(OUT, 'w') as f:
        f.write(txt[:txt.index('window.E1200_SOUNDS')])
        f.write('window.E1200_SOUNDS = ')
        json.dump(doc, f, separators=(',', ':'))
        f.write(';\n')
    print('wrote %s (%d bytes)' % (OUT, os.path.getsize(OUT)))


# the SOS message's alert (wave 3C): an SMS whose user data header holds the element the firmware
# writes on its own SOS messages (apps/messages/sos.ts), received with Receiving options SOS; needs
# an e1200-hle with `smsudh`
SOS_UDH = '020482A682A7'


def capture_sos():
    """the SOS message's alert into assets/sounds/sounds.js as 'sos', the other sounds left as
    they are; which .cla table entry it is, from E1200_WATCH_READS on the table's MIDI files"""
    os.makedirs(TMP, exist_ok=True)
    dump = os.path.join(TMP, 'sos-dsp.bin')
    if os.path.exists(dump):
        os.unlink(dump)
    os.environ['E1200_DSP_DUMP'] = dump
    ms = cla_mids()
    lo = min(a for a, _ in ms.values())
    hi = max(a + len(d) for a, d in ms.values())
    os.environ['E1200_WATCH_READS'] = '0x%x,0x%x' % (lo, hi)
    run = os.path.join(TMP, 'sos-run')
    with hle.Phone(run, secs=300) as ph:
        ph.cmd('sleep 20000')
        t0 = float(ph.cmd('time'))
        ph.cmd('smsudh %s +48555 I am in an emergency. Please help me' % SOS_UDH)
        ph.cmd('sleep 9000')
    del os.environ['E1200_WATCH_READS']
    log = open(os.path.join(os.path.dirname(run), 'sos-run.log'), errors='replace').read()
    seen = {}
    for m in re.finditer(r'reads: ([0-9a-f]{8}) pc \S+ lr \S+ t ([0-9.]+)', log):
        addr = int(m.group(1), 16)
        if float(m.group(2)) < t0:
            continue
        for name, (a, d) in ms.items():
            if a <= addr < a + len(d):
                seen[name] = seen.get(name, 0) + 1
    print('MIDI files read after the message: %s' % seen)
    entry = max(seen, key=seen.get) if seen else '?'
    ss = [st for st in streams(dump) if st['start'] / 1e9 >= t0]
    if not ss:
        raise SystemExit('no stream after the message (an e1200-hle with E1200_DSP_DUMP and smsudh?)')
    fr = ss[0]['frames']
    txt = open(OUT).read()
    doc = json.loads(txt[txt.index('=') + 1:].rstrip().rstrip(';'))
    data = zlib.compress(encode(fr), 9)[2:-4]
    doc['sounds']['sos'] = dict(name='SOS message received', source='cla table entry %s' % entry[3:], frames=len(fr),
                                data=base64.b64encode(data).decode())
    print('sos: %d frames, %.3f s, from %.4f s (the message sent at %.3f s), entry %s' % (
        len(fr), len(fr) * 0.0064, ss[0]['start'] / 1e9, t0, entry))
    with open(OUT, 'w') as f:
        f.write(txt[:txt.index('window.E1200_SOUNDS')])
        f.write('window.E1200_SOUNDS = ')
        json.dump(doc, f, separators=(',', ':'))
        f.write(';\n')
    print('wrote %s (%d bytes)' % (OUT, os.path.getsize(OUT)))


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'mids':
        mids(sys.argv[2])
    elif len(sys.argv) >= 2 and sys.argv[1] == 'capture':
        capture()
    elif len(sys.argv) >= 2 and sys.argv[1] == 'capture-game':
        capture_game()
    elif len(sys.argv) >= 2 and sys.argv[1] == 'capture-sos':
        capture_sos()
    elif len(sys.argv) >= 2 and sys.argv[1] == 'list':
        listing()
    else:
        print(__doc__)
