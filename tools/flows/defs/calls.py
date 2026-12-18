"""Wave 2B, calls: the ring screen, a call made, the call in progress, its options and overlays,
hold, the end screens, the light through a call.

Every flow starts at power-on; the idle screen is up at 15.24 s. An incoming call (`call N`) at
t rings on the paging grid: the status bar's call icon at T = the first point 385.9 ms past the
470.769 ms grid at least 764 ms after t (model/network.ts ringTime), the ring screen 320.4 ms
later. A call made: the digits typed on the idle screen (wave 2A's dialler) and Dial. These flows use `frames all` (the arc, the
timer and the status bar's icon are partial windows).
"""
import math

P = 470.769          # the paging period (102 TDMA frames)


def ring_time(t):
    """the status bar's call icon of a `call` at t (lit idle): model/network.ts ringTime"""
    k = math.ceil((t + 764 - 385.9) / P - 1e-9)
    return 385.9 + k * P


class Seq:
    """Steps with the phone's time tracked, so shots land where they are meant to."""

    def __init__(self):
        self.t, self.out = 0.0, []

    def do(self, line, ms=0):
        self.out.append(line)
        self.t += ms
        return self

    def key(self, k, hold=120):
        return self.do('key %s %d' % (k, hold), hold + 60)

    def keys(self, ks, gap=0):
        for k in ks.split():
            self.key(k)
            self.sleep(gap)
        return self

    def sleep(self, ms):
        ms = int(round(ms))
        return self.do('sleep %d' % ms, ms) if ms > 0 else self

    def to(self, t):
        return self.sleep(t - self.t)

    def light(self, ms, step=5):
        ms = int(round(ms))
        return self.do('light %d %d' % (ms, step), ms)

    def light_to(self, t, step=5):
        return self.light(t - self.t, step)

    def shot(self, name):
        return self.do('shot ' + name)

    def call(self, number='5550003'):
        """an incoming call now; returns T (its call icon)"""
        self.do('call ' + number)
        return ring_time(self.t)

    def dial(self, number='5550003', gap=0):
        """type the number on the idle screen (the dialler) and press Dial; returns the Dial key's
        press time"""
        for d in number:
            self.key(d)
            self.sleep(gap)
        k = self.t
        self.key('call')
        return k

    def steps(self):
        return '\n'.join(self.out)


def incoming():
    """a call answered with Accept, two seconds of it, ended with End"""
    s = Seq().sleep(20000)
    s.do('frames all ring')
    T = s.call()
    s.to(T + 100).shot('icon')
    s.to(T + 400).shot('ring')
    s.to(T + 700).shot('arc-1')
    s.to(T + 1650).shot('arc-4')
    s.do('frames stop').to(T + 2300)
    s.do('frames all accept')
    a = s.t
    s.key('lsk').light_to(a + 1500).shot('active')
    s.light_to(a + 3500).shot('timer-2')
    s.do('frames stop')
    s.do('frames all end')
    e = s.t
    s.key('end').to(e + 100).shot('ending')
    s.to(e + 330).shot('blink')
    s.to(e + 1250).shot('ended')
    s.light_to(e + 2600).shot('idle')
    s.do('frames stop')
    s.light(13000)
    return s.steps()


def reject():
    """Reject while ringing: "Rejected" with the arc turning, then the idle screen (the missed
    call card is the idle screen's, wave 2A: Exit closes it, End on the idle screen does nothing)"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 1000)
    s.do('frames all reject')
    r = s.t
    s.key('rsk').to(r + 150).shot('rejected')
    s.to(r + 500).shot('arc')
    s.light_to(r + 1600)
    s.do('frames stop')
    s.key('rsk').light(16000)
    return s.steps()


def end_ringing():
    """End while ringing rejects too"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 1300)
    s.do('frames all reject')
    r = s.t
    s.key('end').to(r + 150).shot('rejected')
    s.light_to(r + 1600)
    s.do('frames stop')
    s.key('rsk').light(3000).shot('idle')
    return s.steps()


def missed():
    """the far end stops calling: "Call missed", then the idle screen with the card (closed)"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 1400)
    s.do('frames all missed')    # not just before the hangup: e1200-hle's event times move with the polling
    s.to(T + 1500)
    h = s.t
    s.do('hangup').to(h + 300).shot('missed')
    s.light_to(h + 1600)
    s.do('frames stop')
    s.key('rsk').light(16000)
    return s.steps()


def answer_dial():
    """Dial answers; the far end hangs up after three seconds"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 1720)
    s.do('frames all accept')
    a = s.t
    s.key('call').light_to(a + 3000).shot('active')
    s.do('frames stop')
    s.light_to(a + 4000)
    s.do('frames all end')
    s.light_to(a + 4100)
    h = s.t
    s.do('hangup').light_to(h + 200).shot('ending')
    s.light_to(h + 400).shot('blink')
    s.light_to(h + 1350).shot('ended')
    s.light_to(h + 2600).shot('idle')
    s.do('frames stop')
    s.light(14000)
    return s.steps()


def outgoing():
    """a call made: Dialling..., Connecting..., the call, End"""
    s = Seq().sleep(19000)
    s.do('frames all dial')
    k = s.dial()
    s.to(k + 200).shot('dialling')
    s.to(k + 1100).shot('icon-off')
    s.light_to(k + 1700).shot('connecting')
    s.light_to(k + 4600).shot('active')
    s.light_to(k + 6000).shot('timer')
    s.do('frames stop')
    s.do('frames all end')
    e = s.t
    s.key('end').to(e + 120).shot('ending')
    s.to(e + 1300).shot('ended')
    s.light_to(e + 2600).shot('idle')
    s.do('frames stop')
    s.light(13000)
    return s.steps()


def cancel():
    """Cancel while dialling: "Call ended" with the arc turning. (After this the genuine phone
    answered "Not allowed" to every new call, until e1200-hle's network learned to release it)"""
    s = Seq().sleep(19000)
    s.do('frames all cancel')
    k = s.dial()
    s.to(k + 780)
    c = s.t
    s.key('rsk').shot('cancelled')
    s.light_to(c + 2000).shot('idle')
    s.do('frames stop')
    s.light(15000)
    return s.steps()


def busy():
    """a busy far end: "Connecting..." stays (the network's busy tone); End"""
    s = Seq().sleep(18000)
    s.do('busy on')
    s.do('frames all busy')
    k = s.dial()
    s.light_to(k + 3000).shot('busy')
    e = s.t
    s.key('end').shot('ended')
    s.light_to(e + 2000).shot('idle')
    s.do('frames stop')
    s.light(13000)
    return s.steps()


def hold():
    """Hold and Retrieve, with their popups; the options popup opened and closed"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 1720).key('call').to(T + 3400)
    s.do('frames all hold')
    s.to(T + 3500)
    h = s.t
    s.key('rsk').to(h + 500).shot('held-popup')
    s.to(h + 2300).shot('held')
    s.to(h + 3000)
    r = s.t
    s.key('rsk').to(r + 500).shot('retrieved-popup')
    s.to(r + 2400).shot('retrieved')
    s.do('frames stop')
    s.do('frames all options')
    o = s.t
    s.key('lsk').to(o + 400).shot('options')
    s.key('rsk').sleep(300).shot('back')
    s.do('frames stop')
    s.key('end').sleep(2500)
    return s.steps()


def in_call(s):
    """an incoming call answered with Dial; returns the answer's time"""
    s.sleep(20000)
    T = s.call()
    s.to(T + 1720)
    a = s.t
    s.key('call').to(a + 1500)
    return a


def options():
    """the in-call Options: the greyed row, scrolling, the Message submenu, Speaker on, Mute, Mute
    keytone (each changing its row and the call screen), the OK key's speaker"""
    s = Seq()
    in_call(s)
    s.do('frames all options')
    s.sleep(100)
    s.key('lsk').sleep(300).shot('open')
    s.keys('down down down', 200).shot('greyed')
    s.key('down').sleep(300).shot('new-call')
    s.key('down').sleep(300).shot('scrolled')
    s.keys('down down down down', 200).shot('message')
    s.key('ok').sleep(400).shot('submenu')
    s.key('down').sleep(300).shot('submenu-2')
    s.key('left').sleep(400).shot('back-up')
    s.key('down').sleep(300).shot('end-call')
    s.key('down').sleep(300).shot('wrapped')
    s.key('1').sleep(500).shot('speaker')
    s.do('frames stop')
    s.key('lsk').sleep(500).shot('normal')
    s.key('2').sleep(600).shot('muted')
    s.key('lsk').sleep(500).shot('unmute')
    s.key('3').sleep(500).shot('keytone')
    s.key('lsk').sleep(500).shot('unmute-keytone')
    s.key('rsk').sleep(500)
    s.do('frames all ok')
    s.sleep(100)
    s.key('ok').sleep(500).shot('ok-normal')
    s.key('ok').sleep(500).shot('ok-speaker')
    s.do('frames stop')
    s.key('end').sleep(2500)
    return s.steps()


def volume():
    """the volume pyramid: on the ring screen (up, down, then left to close), in the call (down
    first, then up twice, then left to close)"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 900)
    s.do('frames all ring')
    s.sleep(100)
    s.key('up').sleep(400).shot('ring-up')
    s.key('down').sleep(400).shot('ring-down')
    s.light(2600).shot('ring-closed')
    s.do('frames stop')
    s.key('call').sleep(1500)
    s.do('frames all call')
    s.sleep(100)
    s.key('down').sleep(400).shot('call-down')
    s.key('up').sleep(300)
    s.key('up').sleep(400).shot('call-up')
    s.light(2600).shot('call-closed')
    s.do('frames stop')
    s.key('end').sleep(2500)
    return s.steps()


def number():
    """digits in a call: "Enter number", typing, Clear, Clear held, Exit; its Options; New call and
    Send DTMF from the call's Options"""
    s = Seq()
    in_call(s)
    s.do('frames all enter')
    s.sleep(100)
    s.key('3').sleep(300).shot('enter-3')
    s.keys('4 star hash', 0).sleep(300).shot('typed')
    s.sleep(500).shot('blink')
    s.key('rsk').sleep(400).shot('clear')
    s.key('rsk', 1200).sleep(400).shot('cleared')
    s.key('rsk').sleep(400).shot('exit')
    s.do('frames stop')
    s.key('5').sleep(300)
    s.key('lsk').sleep(500).shot('enter-options')
    s.key('down').sleep(300).shot('enter-options-2')
    s.key('rsk').sleep(500).shot('enter-back')
    s.key('rsk').sleep(300).key('rsk').sleep(400)
    s.do('frames all new')
    s.sleep(100)
    s.key('lsk').sleep(500)
    s.key('5').sleep(500).shot('new-call')
    s.key('7').sleep(300).shot('new-call-7')
    s.key('rsk').sleep(300).key('rsk').sleep(500).shot('new-call-exit')
    s.key('lsk').sleep(500)
    s.key('9').sleep(500).shot('dtmf')
    s.keys('1 2', 0).sleep(300).shot('dtmf-12')
    s.key('rsk').sleep(300).key('rsk').sleep(300).key('rsk').sleep(500).shot('dtmf-exit')
    s.do('frames stop')
    s.key('end').sleep(2500)
    return s.steps()


def themed(downs):
    """the call screens in another theme (Display > Theme, `downs` rows down, Save): a call rings,
    is answered, the volume pyramid, Options, Hold, a number typed, the end; the call log list"""
    s = Seq().sleep(20000)
    s.key('lsk').sleep(500).key('9').sleep(600).key('2').sleep(600).key('2').sleep(600)
    for _ in range(downs):
        s.key('down').sleep(300)
    s.key('lsk').sleep(1500).key('end').sleep(1000)
    T = s.call()
    s.to(T + 500).shot('ring')
    s.to(T + 1720)
    s.key('call').sleep(1500).shot('active')
    s.key('up').sleep(400).shot('volume')
    s.sleep(2200)
    s.key('lsk').sleep(400).shot('options')
    s.keys('down down down', 200).shot('greyed')
    s.key('rsk').sleep(500)
    s.key('rsk').sleep(400).shot('held-popup')
    s.sleep(2000).shot('held')
    s.key('rsk').sleep(2500)
    s.key('5').sleep(400).shot('number')
    s.key('rsk').sleep(400)
    s.key('end').sleep(400).shot('box-closed')
    s.key('end').sleep(200).shot('ending')
    s.sleep(1200).shot('ended')
    s.sleep(1500)
    k = s.dial('5550006')
    s.to(k + 500).shot('dialling')
    s.to(k + 1700).shot('connecting')
    s.to(k + 2000).key('rsk').sleep(100).shot('cancelled')
    s.sleep(2500)
    s.key('lsk').sleep(500).key('1').sleep(600).key('1').sleep(600).shot('recent')
    s.key('end').sleep(500)
    return s.steps()


def fill_log(s):
    """calls into the log: a missed call from 5550003, a received one from 5550004 (3 s), a
    dialled one to 5550005 (answered, 2 s), another missed one from 5550003"""
    s.sleep(20000)
    T = s.call('5550003')
    s.to(T + 1500).do('hangup').sleep(2500).key('rsk').sleep(500)
    T = s.call('5550004')
    s.to(T + 1720).key('call').sleep(3000).key('end').sleep(2500)
    k = s.dial('5550005')
    s.to(k + 6500).key('end').sleep(2500)
    T = s.call('5550003')
    s.to(T + 1500).do('hangup').sleep(2500).key('rsk').sleep(500)


def calllog():
    """the Call log with calls in it: the four lists, a number's calls, the options, Delete,
    Delete all (No), Copy to dialling screen, the Call manager's durations"""
    s = Seq()
    fill_log(s)
    s.do('frames all lists')
    s.sleep(100)
    s.key('lsk').sleep(600).key('1').sleep(600).shot('calllog')
    s.key('1').sleep(600).shot('recent')
    s.key('down').sleep(400).shot('recent-2')
    s.key('down').sleep(400).shot('recent-3')
    s.key('down').sleep(400).shot('recent-wrap')
    s.key('right').sleep(400).shot('missed')
    s.key('right').sleep(400).shot('received')
    s.key('right').sleep(400).shot('dialled')
    s.key('right').sleep(400).shot('recent-again')
    s.do('frames stop')
    s.do('frames all view')
    s.sleep(100)
    s.key('ok').sleep(600).shot('view')
    s.key('down').sleep(400).shot('view-2')
    s.key('down').sleep(400).shot('view-wrap')
    s.key('lsk').sleep(600).shot('view-options')
    s.keys('down down down down down down down down', 150).sleep(300).shot('view-options-9')
    s.key('rsk').sleep(500).shot('view-back')
    s.key('rsk').sleep(500).shot('recent-back')
    s.do('frames stop')
    s.do('frames all options')
    s.sleep(100)
    s.key('lsk').sleep(600).shot('options')
    s.keys('down down down down down down down down down', 150).sleep(300).shot('options-10')
    s.key('rsk').sleep(500)
    s.key('lsk').sleep(600).key('5').sleep(800).shot('delete-all')
    s.key('rsk').sleep(800).shot('delete-all-no')
    s.key('lsk').sleep(600).key('4').sleep(800).shot('deleted')
    s.do('frames stop')
    s.key('lsk').sleep(600).key('8').sleep(800).shot('copied')
    s.key('end').sleep(800)
    s.key('lsk').sleep(600).key('1').sleep(600).key('5').sleep(600).shot('manager')
    s.key('1').sleep(600).shot('duration')
    s.keys('down down down', 300).shot('duration-3')
    s.key('end').sleep(800)
    s.key('call').sleep(600).shot('idle-call')
    s.key('end').sleep(1000)
    return s.steps()


def refused():
    """Dial refused: in the Offline profile (Deactivate), then with no service"""
    s = Seq().sleep(20000)
    s.key('up').sleep(800)
    s.keys('down down down down down', 0).sleep(300)
    s.key('lsk').sleep(600).key('1').sleep(3000).key('end').sleep(1000)
    s.do('frames all offline')
    s.sleep(100)
    s.dial('555')
    s.sleep(400).shot('offline')
    s.sleep(2000).shot('offline-stays')
    # (1.5 s after Deactivate the genuine signal icon is still the empty antenna until the
    # registration: the web's leaving Offline shows the bars at once)
    s.key('lsk').sleep(3000).shot('online')
    s.do('frames stop')
    s.key('end').sleep(500)
    s.do('network off').sleep(12000).key('end').sleep(1500)
    s.do('frames all nonet')
    s.sleep(100)
    s.dial('555')
    s.sleep(300).shot('no-network')
    s.sleep(2300).shot('idle')
    s.do('frames stop')
    return s.steps()


def refused_nosim():
    """no SIM: any number is refused for an emergency call only; Back"""
    s = Seq().sleep(20000)
    s.do('frames all nosim')
    s.sleep(100)
    s.dial('555')
    s.sleep(400).shot('emergency-only')
    s.key('rsk').sleep(600).shot('back')
    s.do('frames stop')
    return s.steps()


def emergency():
    """112 with a SIM: an emergency call, named so"""
    s = Seq().sleep(20000)
    s.do('frames all dial')
    s.sleep(100)
    k = s.dial('112')
    s.to(k + 500).shot('dialling')
    s.to(k + 1800).shot('connecting')
    s.to(k + 4800).shot('active')
    s.do('frames stop')
    s.key('end').sleep(400).shot('ending')
    s.sleep(2500).shot('idle')
    return s.steps()


def asleep():
    """a call to a sleeping, locked phone: the panel wakes to the ring screen; answered, the light
    dims and the panel sleeps in the call (no keypad lock); up only wakes it, a digit wakes it and
    opens the number box, End ends the call from a sleeping panel"""
    s = Seq().sleep(20000)
    s.key('end').sleep(16000)
    s.do('frames all ring')
    T = s.call()
    s.light_to(T + 1200)
    s.shot('ring')
    s.do('frames stop')
    s.to(T + 2420)
    a = s.t
    s.key('call').light_to(a + 7000).shot('asleep')
    s.do('frames all wake')
    s.sleep(100)
    s.key('up').light(1500).shot('woken')
    s.do('frames stop')
    s.light(11000).shot('asleep-2')
    s.do('frames all digit')
    s.sleep(100)
    s.key('5').light(1200).shot('digit')
    s.do('frames stop')
    s.key('rsk').sleep(300).key('rsk').light(11000)
    s.do('frames all end')
    s.sleep(100)
    s.key('end').light(1500).shot('ending')
    s.do('frames stop')
    s.light(2500).shot('idle')
    s.light(13000)
    return s.steps()


def sounds():
    """the call screens' sounds on both sides (tools/flows/sound.py): a call made (the network's
    ringback, the connect tone, the far end hanging up: the end tone), a busy far end (its tone,
    the connect tone, End: the end tone), a call rejected and a call missed (the ringtone and its
    stop). The recordings start after the digits, so their key tones stay out."""
    s = Seq().sleep(16000)
    for d in '5550003':
        s.key(d).sleep(300)   # apart, so that their tones do not queue (1G: fast typing queues)
    s.sleep(500).do('record start outgoing')
    k = s.t
    s.key('call').to(k + 6000).do('hangup').sleep(3000).do('record stop')
    s.do('busy on').key('end').sleep(1500)
    for d in '5550006':
        s.key(d).sleep(300)
    s.sleep(500).do('record start busy')
    k = s.t
    s.key('call').to(k + 4000).key('end').sleep(3000).do('record stop')
    s.do('busy off').key('end').sleep(1000)
    s.do('record start reject')
    T = s.call('5550004')
    s.to(T + 4000).key('rsk').sleep(2500).do('record stop')
    s.key('rsk').sleep(1000)
    s.do('record start missed')
    T = s.call('5550007')
    s.to(T + 4000).do('hangup').sleep(2500).do('record stop')
    return s.steps()


FLOWS = {
    'calls-incoming': {'steps': incoming()},
    'calls-reject': {'steps': reject()},
    'calls-reject-end': {'steps': end_ringing()},
    'calls-missed': {'steps': missed()},
    'calls-answer': {'steps': answer_dial()},
    'calls-outgoing': {'steps': outgoing()},
    'calls-cancel': {'steps': cancel()},
    'calls-busy': {'steps': busy()},
    'calls-hold': {'steps': hold()},
    'calls-options': {'steps': options()},
    'calls-volume': {'steps': volume()},
    'calls-number': {'steps': number()},
    'calls-log': {'steps': calllog()},
    'calls-refused': {'steps': refused()},
    'calls-refused-nosim': {'hle': ['--no-sim'], 'web': '&sim=0', 'steps': refused_nosim()},
    'calls-emergency': {'steps': emergency()},
    'calls-asleep': {'steps': asleep()},
    'calls-sound': {'steps': sounds()},
    'calls-theme-skyline': {'steps': themed(1)},
    'calls-theme-emerald': {'steps': themed(2)},
}

# Enter number in a call: the cursor moves in the digits (left, right, a digit put in, Clear)
def _cursor():
    s = Seq()
    in_call(s)
    for d in '5550011':
        s.key(d, 60).sleep(90)
    s.shot('typed')
    for name, key in (('l1', 'left'), ('l2', 'left'), ('ins', '9'), ('r1', 'right'), ('clr', 'rsk')):
        s.key(key, 60).sleep(40).shot(name)
    return s.steps()


FLOWS['calls-number-cursor'] = {'steps': _cursor()}
