"""Wave 3A, interruptions over any screen: an incoming
call, an alarm ringing, a message arriving and the timer ending over the apps' screens, the light
and the automatic keypad lock over them, and the alarm that switches the phone on.

Every flow starts at power-on (the idle screen at 15.27 s). An incoming call (`call N`) at t rings
on the paging grid: its status bar icon at T = calls.ring_time(t), the ring screen 320.4 ms later
(calls.py). Flows are named `int-<what>-<over>`.
"""
import importlib.util
import os

_spec = importlib.util.spec_from_file_location('int_calls', os.path.join(os.path.dirname(__file__), 'calls.py'))
_calls = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_calls)
ring_time = _calls.ring_time


class Seq(_calls.Seq):
    """calls.py's steps with the time tracked; `light` advances whole steps, as flow.py runs it"""

    def light(self, ms, step=5):
        n = -(-int(round(ms)) // step)
        return self.do('light %d %d' % (n * step, step), n * step) if n > 0 else self


def menu(s, cell, wait=900):
    """the main menu's cell `cell` from the idle screen"""
    return s.key('lsk').sleep(600).key(str(cell)).sleep(wait)


def ring_over(s, name):
    """an incoming call now: shots of the ring screen; returns T"""
    T = s.call()
    s.to(T + 500).shot(name + '-ring')
    return T


def reject_back(s, name, back=2500):
    """Reject the ringing call: "Rejected", then the screen it rang over (frames all NAME)"""
    s.do('frames all ' + name)
    r = s.t
    s.key('rsk').to(r + 300).shot(name + '-rejected')
    s.light_to(r + back, 10).shot(name + '-back')
    s.do('frames stop')
    return r


def accept_end(s, name, talk=2000, back=2800):
    """Accept, talk, End: "Call ended", then the screen it rang over"""
    s.do('frames all ' + name)
    a = s.t
    s.key('lsk').light_to(a + talk, 10).shot(name + '-active')
    e = s.t
    s.key('end').light_to(e + back, 10).shot(name + '-back')
    s.do('frames stop')
    return e


def call_list():
    """a call over a list (Settings, the third row highlighted): Rejected, the list again; the
    missed call card waits for the idle screen"""
    s = Seq().sleep(20000)
    menu(s, 9).key('down').sleep(400).key('down').sleep(400).shot('list')
    ring_over(s, 'list')
    reject_back(s, 'list')
    s.key('down').sleep(600).shot('list-down')
    s.key('end').sleep(900).shot('idle')
    return s.steps()


def call_memo():
    """a call over Memo's editor with a T9 word being typed: back to the editor, the word still
    open; typing on; End's "Save?" """
    s = Seq().sleep(20000)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6'.split():
        s.key(d).sleep(250)
    s.sleep(500).shot('typing')
    ring_over(s, 'memo')
    reject_back(s, 'memo')
    s.sleep(1000).shot('memo-later')
    s.key('3').sleep(600).shot('typed')
    s.key('end').sleep(900).shot('end')
    return s.steps()


def call_game():
    """a call over the game's menu (its title music playing): Rejected, then "Application
    paused. Continue?" over the game; Yes: the game again"""
    s = Seq().sleep(16000).key('lsk').sleep(1000).key('4').sleep(5000).shot('game')
    s.do('record start ring')
    s.do('frames all ring')
    T = s.call()
    s.to(T + 500).shot('game-ring')
    s.do('frames stop')
    reject_back(s, 'game', 3000)
    s.do('frames all yes')
    s.key('lsk').sleep(1500).shot('yes')
    s.do('frames stop')
    s.do('record stop')
    return s.steps()


def call_game_board():
    """a call over a game being played (sound off): answered and ended, the question; No leaves
    the game for the main menu"""
    s = Seq().sleep(16000).key('lsk').sleep(1000).key('4').sleep(300).key('ok').sleep(400)
    s.key('down').key('ok').sleep(400).key('ok').sleep(400).key('down').key('ok').sleep(400)
    s.key('up').key('ok').sleep(4000).shot('board')
    s.do('frames all ring')
    T = s.call()
    s.to(T + 500).shot('board-ring')
    s.do('frames stop')
    accept_end(s, 'board', 2000, 3000)
    s.sleep(2000).shot('board-q-later')
    s.do('frames all no')
    s.key('rsk').sleep(1500).shot('no')
    s.do('frames stop')
    s.key('4').sleep(1500).shot('again')
    return s.steps()


def call_popup():
    """a call over Memo's "Save?" (End with text): back to the question; and over an info popup
    ("Saved", 0.72 s from 318.5 ms after OK) that would have closed during the call"""
    s = Seq().sleep(20000)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6 3'.split():
        s.key(d).sleep(250)
    s.key('end').sleep(900).shot('save-q')
    ring_over(s, 'question')
    reject_back(s, 'question')
    s.key('rsk').sleep(1000).shot('no')
    s.key('rsk').sleep(600)   # the missed call card: Exit
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6 3'.split():
        s.key(d).sleep(250)
    T = s.call()
    s.to(T - 500)
    s.key('ok').to(T + 100).shot('saved')
    s.to(T + 600).shot('saved-ring')
    reject_back(s, 'saved')
    return s.steps()


def call_dialler():
    """a call over the dialler with digits: answered, two seconds, End: the dialler again; then
    rejected over it"""
    s = Seq().sleep(20000)
    for d in '1 2 3'.split():
        s.key(d).sleep(250)
    s.sleep(500).shot('dialler')
    ring_over(s, 'dialler')
    accept_end(s, 'dialler')
    s.sleep(800).shot('dialler-later')
    ring_over(s, 'dialler2')
    reject_back(s, 'dialler2')
    s.key('4').sleep(600).shot('typed')
    return s.steps()


def call_calendar():
    """a call over the Calendar (the cursor moved): answered and ended, then the far end giving
    up (Call missed): the Calendar again each time"""
    s = Seq().sleep(20000)
    menu(s, 3).key('right').sleep(400).key('down').sleep(400).shot('calendar')
    ring_over(s, 'calendar')
    s.sleep(10)   # Accept where 2B's FACCH model holds (some phases a step later)
    accept_end(s, 'calendar')
    s.key('right').sleep(600).shot('moved')
    T = s.call()
    s.to(T + 1400)
    s.do('frames all missed')
    h = s.t
    s.do('hangup').to(h + 300).shot('missed')
    s.light_to(h + 2600, 10).shot('missed-back')
    s.do('frames stop')
    return s.steps()


def timer_start(s, digits='0 0 0 1 0 0'):
    """Applications > Timer: Set, the time, Start"""
    menu(s, 7).key('3').sleep(600).key('lsk').sleep(600)
    for d in digits.split():
        s.key(d).sleep(150)
    return s.key('lsk').sleep(1000)


def call_timer():
    """a call over the running Timer (one minute): answered and ended, the Timer still counting
    (its hand from 12 o'clock again)"""
    s = Seq().sleep(20000)
    timer_start(s).shot('timer')
    ring_over(s, 'timer')
    accept_end(s, 'timer')
    s.sleep(1500).shot('timer-later')
    return s.steps()


def call_stopwatch():
    """a call over the running Stopwatch: rejected, still running; a lap"""
    s = Seq().sleep(20000)
    menu(s, 7).key('4').sleep(600).key('lsk').sleep(1500).shot('stopwatch')
    ring_over(s, 'stopwatch')
    reject_back(s, 'stopwatch')
    s.sleep(1500).shot('stopwatch-later')
    s.key('lsk').sleep(600).shot('lap')
    return s.steps()


def call_multitap():
    """a call while a multi-tap letter waits (T9 off; the letter commits 762 ms after its key's
    release): the letter as the call left it"""
    s = Seq().sleep(20000)
    menu(s, 6).key('lsk').sleep(900)
    s.do('down hash').sleep(1500).do('up hash').sleep(600)
    s.key('4').sleep(1000).shot('abc')
    T = s.call()
    s.to(T - 420)
    s.key('2').to(T + 600).shot('pending-ring')
    reject_back(s, 'pending')
    s.key('3').sleep(1200).shot('typed')
    return s.steps()


def call_options():
    """a call over an options popup (Memo's list): back to the options; over the main menu"""
    s = Seq().sleep(20000)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6 3'.split():
        s.key(d).sleep(250)
    s.key('ok').sleep(1500).key('lsk').sleep(600).key('down').sleep(400).shot('options')
    ring_over(s, 'options')
    reject_back(s, 'options')
    s.key('down').sleep(400).shot('options-down')
    s.key('end').sleep(900).key('rsk').sleep(600).key('lsk').sleep(900).key('right').sleep(400).shot('menu')
    ring_over(s, 'menu')
    reject_back(s, 'menu')
    return s.steps()


def call_calc():
    """a call over the Calculator with a sum typed (its cursor blinking): back to it; the answer"""
    s = Seq().sleep(20000)
    menu(s, 7).key('1').sleep(900)
    s.key('1').sleep(200).key('2').sleep(200).key('right').sleep(400).key('3').sleep(600).shot('calc')
    ring_over(s, 'calc')
    reject_back(s, 'calc')
    s.key('ok').sleep(800).shot('answer')
    return s.steps()


def call_form():
    """a call over Time and date's form, an hour half typed: back to it, the part still to type"""
    s = Seq().sleep(20000)
    menu(s, 9).key('3').sleep(900).key('1').sleep(300).shot('form')
    ring_over(s, 'form')
    reject_back(s, 'form')
    s.key('2').sleep(600).shot('typed')
    s.key('rsk').sleep(900).shot('cancelled')
    return s.steps()


# ---------------------------------------------------------------- an alarm ringing over screens

def idle_until(s, t):
    """keep the idle screen lit (End every 9 s) until t"""
    while t - s.t > 3000:
        s.key('end').sleep(min(7800, int(t - s.t) - 2900))
    return s.to(t)


def ring_at(s, name, record=True):
    """alarm 1 rings at 10:09 (60000 ms): frames from before it, shots of the ring"""
    s.to(59700)
    s.do('frames all ' + name)
    if record:
        s.do('record start ' + name)
    s.light_to(60600, 10).shot(name + '-ring')
    s.light_to(62000, 10).shot(name + '-ring2')
    s.do('frames stop')
    if record:
        s.do('record stop')
    return s


def answer(s, name, key):
    """Snooze (rsk) or Confirm (lsk) the ringing alarm: back to the screen under it"""
    s.do('frames all ' + name)
    k = s.t
    s.key(key).light_to(k + 1200, 10).shot(name + '-back')
    s.do('frames stop')
    return s


def alarm_memo():
    """the alarm over Memo's editor with a T9 word open: Snooze, the editor again; typing on"""
    s = Seq().sleep(20000)
    alarm_set(s)
    idle_until(s, 52000)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6'.split():
        s.key(d).sleep(250)
    s.sleep(500).shot('typing')
    ring_at(s, 'memo')
    answer(s, 'snooze', 'rsk')
    s.key('3').sleep(800).shot('typed')
    return s.steps()


def alarm_calendar():
    """the alarm over the Calendar: Confirm, the Calendar again"""
    s = Seq().sleep(20000)
    alarm_set(s)
    idle_until(s, 54000)
    menu(s, 3).key('right').sleep(400).shot('calendar')
    ring_at(s, 'calendar', record=False)
    answer(s, 'confirm', 'lsk')
    s.key('right').sleep(600).shot('moved')
    return s.steps()


def alarm_call(alerts=True):
    """the alarm during a call (Alerts during calls On, the default, or Off): what the call
    screen shows and sounds; End the call: the alarm then; Confirm"""
    s = Seq().sleep(20000)
    if not alerts:
        menu(s, 9).key('6').sleep(900).key('1').sleep(900).key('1').sleep(900).key('5').sleep(900)
        s.key('lsk').sleep(600).key('1').sleep(1500).key('end').sleep(900)
    alarm_set(s)
    idle_until(s, 53000)
    T = s.call()
    s.to(T + 1500)
    s.key('lsk').sleep(1500).shot('call')
    ring_at(s, 'incall')
    s.light(3000, 10).shot('incall-5s')
    s.do('frames all end')
    s.do('record start end')
    e = s.t
    s.key('end').light_to(e + 3500, 10).shot('ended')
    s.do('record stop')
    s.do('frames stop')
    answer(s, 'confirm', 'lsk')
    return s.steps()


def alarm_game():
    """the alarm over the game's menu, its title music playing: Snooze; "Application paused.
    Continue?"; Yes"""
    s = Seq().sleep(20000)
    alarm_set(s)
    idle_until(s, 52000)
    s.key('lsk').sleep(600).key('4').sleep(5000).shot('game')
    ring_at(s, 'game')
    answer(s, 'snooze', 'rsk')
    s.sleep(2000).shot('after')
    s.key('lsk').sleep(1500).shot('yes')
    return s.steps()


def alarm_locked():
    """the alarm while the keypad is locked (by * held) and lit by a key: Confirm"""
    s = Seq().sleep(20000)
    alarm_set(s)
    idle_until(s, 50000)
    s.do('down star').sleep(1500).do('up star').sleep(2500).shot('locked')
    s.to(58500)
    s.key('5').sleep(300).shot('nag')
    ring_at(s, 'locked', record=False)
    answer(s, 'confirm', 'lsk')
    s.sleep(2000).shot('after')
    return s.steps()


# ---------------------------------------------------------------- a message arriving over screens

def sms_over(s, name, wait=5000):
    """a message from the test network now: frames, the sound and shots for `wait` ms"""
    s.do('frames all ' + name)
    s.do('record start ' + name)
    s.do('sms 5550003 Interrupted')
    s.light(wait, 10).shot(name + '-sms')
    s.do('record stop')
    s.do('frames stop')
    return s


def sms_memo():
    """a message over Memo's editor with a T9 word open; typing on; End and the idle screen's card"""
    s = Seq().sleep(20000)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6'.split():
        s.key(d).sleep(250)
    s.sleep(500).shot('typing')
    sms_over(s, 'memo')
    s.key('3').sleep(800).shot('typed')
    s.key('end').sleep(900).key('rsk').sleep(1200).shot('idle')
    return s.steps()


def sms_list():
    """a message over a list (Settings) and over the Calendar; back on the idle screen, the card"""
    s = Seq().sleep(20000)
    menu(s, 9).key('down').sleep(400).shot('list')
    sms_over(s, 'list')
    s.key('down').sleep(400).shot('list-down')
    s.key('end').sleep(900).key('rsk').sleep(600)
    menu(s, 3).shot('calendar')
    sms_over(s, 'calendar')
    s.key('end').sleep(1200).shot('idle')
    return s.steps()


def sms_call():
    """a message during a call: what the call screen shows and sounds; the call ended, the card"""
    s = Seq().sleep(20000)
    T = s.call()
    s.to(T + 1500)
    s.key('lsk').sleep(1500).shot('call')
    sms_over(s, 'call', 6000)
    e = s.t
    s.key('end').light_to(e + 3500, 10).shot('ended')
    return s.steps()


def sms_game():
    """a message over the game's menu (its title music playing): what shows and sounds"""
    s = Seq().sleep(16000).key('lsk').sleep(1000).key('4').sleep(5000).shot('game')
    sms_over(s, 'game')
    s.key('lsk').sleep(1500).shot('after')
    return s.steps()


# ---------------------------------------------------------------- the timer ending over screens

def timer_memo():
    """the Timer (10 s) ends over Memo's editor with a T9 word open: the time-out popup over it
    (when, behind another screen, is not modelled; the shot comes after it); OK, the
    editor again; typing on"""
    s = Seq().sleep(20000)
    menu(s, 7).key('3').sleep(600).key('lsk').sleep(600)
    for d in '0 0 0 0 1 0'.split():
        s.key(d).sleep(0)
    s.sleep(300)
    st = s.t
    s.key('lsk').sleep(400).key('end').sleep(600)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6'.split():
        s.key(d).sleep(250)
    s.to(st + 12500).shot('timeout')
    s.do('frames all ok')
    s.do('down ok').sleep(150).do('up ok').sleep(900).shot('ok')
    s.do('frames stop')
    s.key('3').sleep(800).shot('typed')
    return s.steps()


def timer_call():
    """the Timer (10 s) ends during a call: what the call shows; End the call; the time-out then"""
    s = Seq().sleep(20000)
    menu(s, 7).key('3').sleep(600).key('lsk').sleep(600)
    for d in '0 0 0 0 1 0'.split():
        s.key(d).sleep(0)
    s.sleep(300)
    st = s.t
    s.key('lsk').sleep(400).key('end').sleep(600)
    T = s.call()
    s.to(T + 1500)
    s.key('lsk').sleep(1000).shot('call')
    s.to(st + 10000)
    s.do('record start incall')
    s.sleep(3000).shot('incall')
    s.do('record stop')
    s.do('frames all end')
    e = s.t
    s.key('end').sleep(3500).shot('ended')
    s.do('frames stop')
    s.do('down ok').sleep(150).do('up ok').sleep(900).shot('ok')
    return s.steps()


# ---------------------------------------------------------------- the light and the keypad lock over screens

def lock_left(s, name, wait=16000):
    """left alone: the light dims and the panel sleeps (the keypad locks itself); a key wakes it"""
    s.light(wait, 10).shot(name + '-asleep')
    s.do('frames all ' + name + '-wake')
    k = s.t
    s.key('5').light_to(k + 1500, 10).shot(name + '-woken')
    s.do('frames stop')
    return s


def lock_unlock(s, name):
    """* held: unlocked, and what comes back"""
    s.do('frames all ' + name + '-unlock')
    s.do('down star').sleep(1500).do('up star').light(3000, 10).shot(name + '-unlocked')
    s.do('frames stop')
    return s


def lock_calendar():
    """the Calendar left alone: the light dims, the panel sleeps and the keypad locks; a key shows
    the large clock; * held unlocks: the idle screen, not the Calendar"""
    s = Seq().sleep(20000)
    menu(s, 3).key('right').sleep(400).shot('calendar')
    lock_left(s, 'calendar')
    lock_unlock(s, 'calendar')
    return s.steps()


def lock_memo():
    """Memo's editor with a word typed, left alone: asleep, locked; woken; unlocked: what became of
    the text (Memo opened again)"""
    s = Seq().sleep(20000)
    menu(s, 6).key('lsk').sleep(900)
    for d in '4 6 6 3'.split():
        s.key(d).sleep(250)
    s.sleep(400).shot('typed')
    lock_left(s, 'memo')
    lock_unlock(s, 'memo')
    menu(s, 6).shot('memo-list')
    return s.steps()


def lock_off():
    """Keypad auto-lock Off (Settings > Phone): the Calendar left alone sleeps on it and a key
    wakes it there, unlocked"""
    s = Seq().sleep(20000)
    menu(s, 9).key('4').sleep(900).key('3').sleep(900).key('lsk').sleep(1500).key('end').sleep(900)
    menu(s, 3).key('right').sleep(400).shot('calendar')
    lock_left(s, 'calendar')
    s.key('right').sleep(600).shot('moved')
    return s.steps()


def lock_timer():
    """the running Timer (one minute) and the Stopwatch left alone: the light and the lock over
    them"""
    s = Seq().sleep(20000)
    timer_start(s).shot('timer')
    lock_left(s, 'timer')
    lock_unlock(s, 'timer')
    menu(s, 7).key('4').sleep(600).key('lsk').sleep(600).shot('stopwatch')
    lock_left(s, 'stopwatch')
    return s.steps()


def call_contacts():
    """a call over the Contact list with a search letter typed (its cursor blinking; the caller is
    not in the phonebook): back to it"""
    s = Seq().sleep(20000)
    menu(s, 2).key('1').sleep(1000)
    s.key('3').sleep(1500).shot('search')
    ring_over(s, 'contacts')
    reject_back(s, 'contacts')
    s.key('down').sleep(600).shot('down')
    return s.steps()


def call_messages():
    """a call over a message being read (the viewer) and over Create message with text typed"""
    s = Seq().sleep(18000)
    s.do('sms 5550004 Read me')
    s.sleep(4000)
    s.key('lsk').sleep(1500).shot('viewer')
    ring_over(s, 'viewer')
    reject_back(s, 'viewer')
    s.key('end').sleep(900).key('rsk').sleep(600)
    menu(s, 5).key('1').sleep(1200)
    s.key('5').sleep(300).key('5').sleep(300).key('5').sleep(300).key('down').sleep(800)
    for d in '4 3'.split():
        s.key(d).sleep(250)
    s.sleep(400).shot('compose')
    ring_over(s, 'compose')
    s.sleep(25)   # Accept where 2B's FACCH model holds
    accept_end(s, 'compose')
    s.key('5').sleep(800).shot('typed')
    return s.steps()


def call_compose():
    """a call over Create message with a T9 word open, rejected: over this editor "Rejected" is a
    popup with the number, not the call's end screen; the word finished, typing on in lower case"""
    s = Seq().sleep(20000)
    menu(s, 5).key('1').sleep(1200)
    s.key('5').sleep(300).key('down').sleep(800)
    for d in '4 3'.split():
        s.key(d).sleep(250)
    s.sleep(400).shot('compose')
    ring_over(s, 'compose')
    s.do('record start reject')
    reject_back(s, 'compose', 2700)
    s.do('record stop')
    s.key('5').sleep(800).shot('typed')
    return s.steps()


# ---------------------------------------------------------------- the alarm that switches it on

def alarm_set(s, powerup=True):
    """alarm 1 on at 10:09 (Once only, Alarm tone, snooze 5 minutes, 3 times), saved; Auto
    power-up On (the default) or Off"""
    menu(s, 8)
    s.key('ok').sleep(900).key('right').sleep(400).key('down').sleep(400)
    for d in '1 0 0 9'.split():
        s.key(d).sleep(200)
    if not powerup:
        s.key('up').sleep(400).key('up').sleep(400).key('right').sleep(400).shot('powerup-off')
    return s.key('lsk').sleep(900).key('end').sleep(900)


def switch_off(s):
    """End held 2 s on the idle screen: the power cut 1515 + 4245 ms after the press"""
    s.shot('idle')
    s.do('down end').sleep(2000).do('up end')
    return s


def wake(s, w, name, ring=4324.4, record=None):
    """the phone switched on by the RTC at w: the splash, the ring over black"""
    s.to(w - 300)
    s.do('frames all ' + name)
    if record:
        s.do('record start ' + record)
    s.light_to(w + 800, 10).shot(name + '-splash')
    s.light_to(w + ring + 400, 10).shot(name + '-ring')
    s.do('frames stop')
    return s


def alarm_poweron():
    """switched off with alarm 1 set for 10:09: the RTC switches the phone on (10:09 less half a
    second: e1200-hle's carry), the ring over black; Confirm switches it off again and it stays off"""
    s = Seq().sleep(20000)
    alarm_set(s)
    switch_off(s).light_to(36000, 10).shot('off')
    w = 60041   # e1200-hle: the power cut at 33.541 s, the RTC 27 s on
    wake(s, w, 'wake', record='ring')
    s.light_to(w + 7000, 10).shot('ringing')
    s.do('frames all confirm')
    k = s.t
    s.key('lsk').light_to(k + 900, 10).shot('confirmed')
    s.do('frames stop')
    s.do('record stop')
    s.light(100000, 100).shot('still-off')
    return s.steps()


def next_wake(cut, w, gap_s):
    """e1200-hle's wake for a ring gap_s seconds after the one that switched the phone on at w
    (whose RTC then read that ring's second exactly), the power cut at `cut`"""
    return cut + (gap_s - (cut - w) // 1000) * 1000 - 500


def alarm_poweron_snooze():
    """Snooze switches it off; 10:14 switches it on again ("Now 10:14"), End snoozes too; 10:19,
    the last ring (the Once only alarm turns itself off), OK confirms on its release"""
    s = Seq().sleep(20000)
    alarm_set(s)
    switch_off(s)
    w = 60041
    wake(s, w, 'wake').light_to(w + 6000, 10)
    s.do('record start snooze')
    k = s.t
    s.key('rsk').light_to(k + 900, 10).shot('snoozed')
    s.do('record stop')
    w2 = next_wake(k + 625, w, 300)
    wake(s, w2, 'wake2', 4182.2).light_to(w2 + 6000, 10)
    k = s.t
    s.key('end').light_to(k + 900, 10).shot('end')
    w3 = next_wake(k + 625, w2, 300)
    s.light_to(w3 - 1000, 100)
    wake(s, w3, 'wake3', 4182.2).light_to(w3 + 6000, 10)
    s.do('frames all ok')
    s.do('down ok').light(300, 10).do('up ok').light(900, 10).shot('ok')
    s.do('frames stop')
    s.light(310000, 1000).shot('still-off')
    return s.steps()


def alarm_poweron_timeout():
    """left ringing: the power cut at the ring's minute; 10:14 switches it on again; a digit
    snoozes"""
    s = Seq().sleep(20000)
    alarm_set(s)
    switch_off(s)
    w = 60041
    wake(s, w, 'wake')
    s.light_to(w + 4324.4 + 59000, 100).shot('ring-59s')
    s.do('frames all timeout')
    s.do('record start timeout')
    s.light(3000, 10).shot('timed-out')
    s.do('record stop')
    s.do('frames stop')
    w2 = 360360   # e1200-hle (probe ap-three): the cut at 124.860 s
    s.light_to(w2 - 1000, 100)
    wake(s, w2, 'wake2', 4182.2).light_to(w2 + 6000, 10)
    s.do('frames all digit')
    k = s.t
    s.key('5').light_to(k + 900, 10).shot('digit')
    s.do('frames stop')
    s.light(5000, 100)
    return s.steps()


def alarm_poweron_off():
    """Auto power-up Off: the phone stays off at 10:09"""
    s = Seq().sleep(20000)
    alarm_set(s, powerup=False)
    switch_off(s)
    s.light_to(70000, 100).shot('still-off')
    return s.steps()


FLOWS = {
    'int-call-list': {'steps': call_list()},
    'int-call-memo': {'steps': call_memo()},
    'int-call-game': {'steps': call_game()},
    'int-call-game-board': {'steps': call_game_board()},
    'int-call-popup': {'steps': call_popup()},
    'int-call-dialler': {'steps': call_dialler()},
    'int-call-calendar': {'steps': call_calendar()},
    'int-call-timer': {'steps': call_timer()},
    'int-call-stopwatch': {'steps': call_stopwatch()},
    'int-call-multitap': {'steps': call_multitap()},
    'int-call-options': {'steps': call_options()},
    'int-call-calc': {'steps': call_calc()},
    'int-call-form': {'steps': call_form()},
    'int-call-contacts': {'steps': call_contacts(), 'adn': [('Bob', '5550004'), ('Carol', '5550005'), ('Dave', '5550006')]},
    'int-call-messages': {'steps': call_messages()},
    'int-call-compose': {'steps': call_compose()},
    'int-alarm-memo': {'steps': alarm_memo()},
    'int-alarm-calendar': {'steps': alarm_calendar()},
    'int-alarm-call': {'steps': alarm_call()},
    'int-alarm-call-off': {'steps': alarm_call(False)},
    'int-alarm-game': {'steps': alarm_game()},
    'int-alarm-locked': {'steps': alarm_locked()},
    'int-sms-memo': {'steps': sms_memo()},
    'int-sms-list': {'steps': sms_list()},
    'int-sms-call': {'steps': sms_call()},
    'int-sms-game': {'steps': sms_game()},
    'int-timer-memo': {'steps': timer_memo()},
    'int-timer-call': {'steps': timer_call()},
    'int-lock-calendar': {'steps': lock_calendar()},
    'int-lock-memo': {'steps': lock_memo()},
    'int-lock-off': {'steps': lock_off()},
    'int-lock-timer': {'steps': lock_timer()},
    'int-alarm-poweron': {'steps': alarm_poweron()},
    'int-alarm-poweron-snooze': {'steps': alarm_poweron_snooze()},
    'int-alarm-poweron-timeout': {'steps': alarm_poweron_timeout()},
    'int-alarm-poweron-off': {'steps': alarm_poweron_off()},
}
