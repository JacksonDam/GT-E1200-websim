"""Block 1F, the phone model: battery and charger, power off and on, the SIM's PIN, the test
network's registration, signal, coverage, incoming calls and SMS.

These flows use `frames all NAME` (the firmware's partial windows too: the status bar's icons are
redrawn in place: battery, signal, envelope). Every flow starts at
power-on; the idle screen is up at 15.24 s. The test network's paging blocks come every
470.769 ms from power-on, so call and SMS times below are computed from that grid
(app/src/model/network.ts).
"""

P = 470.769          # the paging period (102 TDMA frames)
MF = P / 2           # the 51-multiframe


class Seq:
    """Steps with the phone's time tracked, so shots land where they are meant to."""

    def __init__(self):
        self.t, self.out, self.last_key = 0, [], None

    def do(self, line, ms=0):
        self.out.append(line)
        self.t += ms
        return self

    def key(self, k='end', hold=120):
        if k == 'end':
            self.last_key = self.t
        return self.do('key %s %d' % (k, hold), hold + 60)

    def sleep(self, ms):
        return self.do('sleep %d' % ms, ms) if ms > 0 else self

    def light(self, ms, step=5):
        return self.do('light %d %d' % (ms, step), ms)

    def to(self, t, every=9000, avoid=()):
        """Wait until t, pressing End every `every` ms (keeps the light on; End does nothing else
        on the idle screen), but not inside the `avoid` windows."""
        while True:
            nxt = (self.last_key if self.last_key is not None else self.t) + every
            if nxt + 180 > t:
                break
            if any(a <= nxt <= b for a, b in avoid):
                self.last_key = nxt
                continue
            self.sleep(int(round(nxt - self.t)))
            self.key()
        return self.sleep(int(round(t - self.t)))

    def steps(self):
        return '\n'.join(self.out)


def batt_drop():
    s = Seq().sleep(20000).do('battery 3450').key()
    for name, at in (('four', 184418.3), ('three', 264467.5), ('two', 304492.1), ('one', 364529.1)):
        s.to(at - 1500).do('frames all %s' % name).light(2500).do('frames stop').do('shot ' + name)
    s.to(388500, avoid=[(388000, 393000)])
    s.do('frames all zero').light(2000).do('shot low').light(2300).do('shot blink').light(1500)
    s.do('frames stop').light(14000).do('shot asleep')
    return s.steps()


def batt_off():
    s = Seq().sleep(20000).do('battery 3300').key()
    s.to(336000, avoid=[(338500, 342500)])
    s.do('frames all off').light(30000).do('frames stop').do('shot off')
    return s.steps()


def ring_time(t):
    """the first ring frame of a `call` at t (lit idle): model/network.ts ringTime"""
    import math
    k = math.ceil((t + 764 - 385.9) / P - 1e-9)
    return 385.9 + k * P


def steps(*parts):
    out = []
    for p in parts:
        out += p if isinstance(p, list) else p.strip().splitlines()
    return '\n'.join(out)


FLOWS = {
    # the battery's level at start-up: one bar from 3478 mV, two from 3594, three from 3697, four
    # from 3742, five from 3846 (bisected; app/src/model/battery.ts)
    'model-batt-1': {'hle': ['--battery', '3500'], 'web': '&battery=3500', 'steps': 'sleep 20000\nshot idle'},
    'model-batt-2': {'hle': ['--battery', '3650'], 'web': '&battery=3650', 'steps': 'sleep 20000\nshot idle'},
    'model-batt-3': {'hle': ['--battery', '3700'], 'web': '&battery=3700', 'steps': 'sleep 20000\nshot idle'},
    'model-batt-4': {'hle': ['--battery', '3800'], 'web': '&battery=3800', 'steps': 'sleep 20000\nshot idle'},

    # a start with a flat battery (level 0): the light dims with the greeting, "Low battery" in
    # the idle screen's place, then the idle screen, dim, with the empty icon blinking
    'model-batt-low': {'hle': ['--battery', '3450'], 'web': '&battery=3450', 'steps': '''
        frames all boot
        light 16000 5
        shot popup
        light 1500 5
        shot idle
        light 1000 5
        shot hidden
        light 1000 5
        shot shown
        frames stop
        light 5000 5
        shot asleep
    '''},

    # the voltage falls from 3900 to 3450 mV at 20 s: the level steps down on HBAT's samples
    # (every 60 s at 5 bars, 20 s at 2-4, 5 s at 0-1), then "Low battery" and the blink
    'model-batt-drop': {'steps': batt_drop()},

    # 3300 mV: the firmware switches the phone off when the mean of 16 samples reaches it
    'model-batt-off': {'steps': batt_off()},

    # the charger while the phone is on (3700 mV, 3 bars): the status bar's icon animates from 2
    # bars to 5 and round, a step every 110 ticks; unplugged, the level again; then the same
    # with the panel asleep (it wakes)
    'model-charger': {'hle': ['--battery', '3700'], 'web': '&battery=3700', 'steps': '''
        sleep 20000
        frames all plug
        charger on
        light 500 5
        shot five
        light 1000 5
        shot two
        light 1000 5
        shot three
        light 1500 5
        charger off
        light 80 5
        shot unplugging
        light 420 5
        shot unplugged
        frames stop
        light 18000 5
        shot asleep
        frames all wake
        charger on
        light 1000 5
        shot plugged-asleep
        frames stop
        light 13000 5
        charger off
        light 1000 5
        shot unplugged-asleep
        light 8000 5
    '''},

    # End held: the power-off; a short press while off does nothing; End held again: the start-up
    'model-power': {'steps': '''
        sleep 20000
        frames all off
        down end
        light 2000 5
        up end
        light 1000 5
        shot logo
        light 4000 5
        frames stop
        shot off
        key end
        light 3000 5
        shot still-off
        frames all on
        down end
        light 2000 5
        up end
        light 1000 5
        shot logo-on
        light 8000 5
        shot greeting
        light 5000 5
        shot idle
        frames stop
        light 16000 5
        shot asleep
    '''},

    # off, the charger plugged in: the charging screen; End held: the phone starts
    'model-charging': {'steps': '''
        sleep 20000
        key end 2000
        sleep 8000
        frames all chg
        charger on
        light 1000 5
        shot splash
        light 1300 5
        shot ring
        light 300 5
        shot ring2
        light 3000 5
        shot bars
        frames stop
        light 4000 5
        frames all boot
        down end
        light 2000 5
        up end
        light 200 5
        shot logo
        light 7000 5
        shot greeting
        light 5000 5
        shot idle
        frames stop
    '''},

    # off, charging, unplugged: "Charger unplugged", then the power goes
    'model-charging-unplug': {'steps': '''
        sleep 20000
        key end 2000
        sleep 8000
        charger on
        sleep 6000
        frames all unplug
        charger off
        light 1000 5
        shot unplugged
        light 2000 5
        frames stop
        shot off
    '''},

    # the SIM asks for its PIN (1234): typing, deleting, too short, a wrong PIN, the right one
    'model-pin': {'hle': ['--sim-pin', '1234'], 'web': '&pin=1234', 'steps': '''
        frames all boot
        light 12000 5
        frames stop
        shot pin
        frames all type
        key 1
        sleep 300
        shot one
        key 2
        sleep 300
        shot two
        key rsk
        sleep 300
        shot deleted
        key 2
        key ok
        light 1000 5
        shot short
        light 2500 5
        shot after-short
        key 0
        key 0
        key 0
        key 0
        key ok
        light 1000 5
        shot wrong
        light 2500 5
        shot after-wrong
        frames stop
        frames all ok
        key 1
        key 2
        key 3
        key 4
        key ok
        light 1500 5
        shot greeting
        light 5000 5
        shot idle
        frames stop
        light 16000 5
        shot asleep
    '''},

    # three wrong PINs: "PIN blocked", the PUK, a new PIN twice, "PIN unblocked", the idle screen
    'model-puk': {'hle': ['--sim-pin', '1234'], 'web': '&pin=1234', 'steps': steps(
        'sleep 12000',
        *[['key 0', 'key 0', 'key 0', 'key 0', 'key ok', 'sleep 2500'] for _ in range(2)],
        'frames all blocked', 'key 0', 'key 0', 'key 0', 'key 0', 'key ok', 'light 1000 5', 'shot blocked',
        'light 2500 5', 'shot puk',
        'key 1', 'key 2', 'key 3', 'key 4', 'key 5', 'key 6', 'key 7', 'key 8', 'shot puk-typed', 'key ok',
        'light 500 5', 'shot new-pin', 'key 4', 'key 3', 'key 2', 'key 1', 'key ok',
        'light 500 5', 'shot confirm', 'key 4', 'key 3', 'key 2', 'key 1', 'key ok',
        'light 1000 5', 'shot unblocked', 'light 2500 5', 'shot greeting', 'light 5000 5', 'shot idle',
        'frames stop',
    )},

    # the signal icon follows RR's filtered level a step per measurement report (one per paging
    # block): falls lag, rises come at once
    'model-signal': {'steps': steps(
        'sleep 18000',
        *[['key end', 'frames all s%d' % i, 'signal %d' % n, 'light 4000 5', 'shot s%d-%d' % (i, n),
           'light 4000 5', 'frames stop'] for i, n in enumerate([0, 5, 3, 4, 1, 2, 5, 4])],
    )},

    # coverage lost: the bars fall, the 12th missed paging block ends the service (no-service icon,
    # no name); back on: the phone finds the cell at its next search (NOT MODELLED to the second:
    # the shot waits 36 s for it)
    'model-coverage': {'steps': steps(
        'sleep 18000', 'key end',
        'frames all off', 'network off', 'light 3000 5', 'shot falling', 'light 3000 5',
        'shot no-service', 'frames stop',
        'key end', 'light 8820 5', 'key end', 'frames all on', 'network on',
        *[['light 8820 5', 'key end'] for _ in range(4)], 'frames stop', 'shot back',
    )},

    # an incoming call on a lit idle screen: the network's paging puts its ring screen on the
    # paging grid (wave 2 draws it); the flow stops just before. Then a call to a sleeping
    # panel: the panel and the light come on 352.6 / 466.6 ms after that grid point
    'model-call': {'steps': steps(
        'sleep 20000', 'call 5550003',
        'sleep %d' % int(ring_time(20000) - 20000 - 30), 'shot before-ring',
        'sleep 3000', 'hangup', 'sleep 6000', 'key end', 'sleep 1500', 'key end',
        'light 20000 5', 'shot asleep',
        'call 5550004', 'light 3000 1',
    )},

    # an SMS to a lit idle screen: the status bar's envelope first, the "1 New message" card
    # 45.5 ms later (wave 2); the shot falls between. Then one to a sleeping panel: the light
    'model-sms': {'steps': steps(
        'sleep 20000', 'frames all sms', 'sms 5550003 Hello',
        'sleep %d' % int(ring_time(20000) + P + 71.7 - 20000 + 20), 'shot envelope', 'frames stop',
        'sleep 2000', 'key end', 'light 20000 5', 'shot asleep',
        'sms 5550004 Second', 'light 3000 1',
    )},
}
