"""2I Alarms: the list, the alarm form (time, repeat, type, tone, volume, snooze, auto power-up),
the ringing screen with Confirm and Snooze, and the alarm's sound.

Every flow boots (the idle screen at 15.24 s) and opens the main menu's Alarms (8): five alarms.
k() is a key, the time after it and a shot; F() wraps steps in a `frames all` record.
"""

MENU = '''
        sleep 20000
        key lsk
        sleep 600
'''
ALARMS = MENU + '''
        key 8              # Alarms: the five alarms
        sleep 900
'''


def flow(steps, pre=ALARMS, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def k(key, wait, name=None):
    return '        key %s\n        sleep %d\n' % (key, wait) + ('        shot %s\n' % name if name else '')


def F(name, steps):
    return '        frames all %s\n' % name + steps + '        frames stop\n'


def typ(keys, gap=200):
    return ''.join(k(c, gap) for c in keys.split())


# alarm 1 on at 10:09 (a minute after power-on), saved; End on the idle screen keeps it lit
SET1009 = k('ok', 900) + k('right', 400) + k('down', 400) + typ('1 0 0 9') + k('lsk', 900) + k('end', 900)


def elapsed(steps):
    """the phone's time (ms) at the end of these steps, as flow.py counts it"""
    t = 0
    for line in steps.strip().splitlines():
        w = line.split('#')[0].split()
        if not w or w[0] in ('hle:', 'web:'):
            continue
        if w[0] == 'key':
            t += (int(w[2]) if len(w) > 2 else 120) + 60
        elif w[0] in ('sleep', 'wait', 'light', 'vib'):
            t += int(w[1])
    return t


def lit(until_ms, at_ms):
    """End every 9 s from `at_ms` (the flow's time now, or the steps so far) until `until_ms`"""
    if isinstance(at_ms, str):
        at_ms = elapsed(ALARMS + at_ms)
    out, t = '', at_ms
    while t + 9180 < until_ms:
        out += k('end', 9000)
        t += 9180
    return out + '        sleep %d\n' % (until_ms - t)


# Alarm type: a value box (Options: Change, Save); its radio list; Vibration rings with the
# vibrator and no sound
TYPE = (k('ok', 900) + k('right', 400) + k('down', 400) + typ('1 0 0 9') + k('down', 400) + k('down', 400, 'type') + F('options', k('lsk', 600, 'options')) + k('down', 400, 'options-d') + k('up', 400)
        + F('change', k('1', 900, 'types')) + k('down', 400, 'types-d') + k('down', 400, 'types-d2') + k('down', 400, 'types-wrap')
        + k('rsk', 900, 'back') + k('ok', 900, 'types-ok') + k('down', 400) + F('chosen', k('lsk', 900, 'vibration'))
        + k('lsk', 600) + F('save', k('2', 900, 'saved')) + k('end', 900))

# Alarm tone: the tabbed list (Default alarm: Alarm; Default melodies: the nine files, each played
# as the cursor reaches it); the chosen melody rings
TONE = (k('ok', 900) + k('right', 400) + k('down', 400) + typ('1 0 0 9') + k('down', 400) + k('down', 400)
        + k('down', 400) + F('open', k('ok', 900, 'tones')) + F('tab', k('right', 600, 'melodies')) + '        record start preview\n'
        + k('down', 1500, 'melodies-d') + '        record stop\n' + k('down', 400) + k('down', 400) + k('down', 400) + k('down', 400, 'melodies-d5')
        + k('right', 600, 'tab-wrap') + k('right', 600) + k('up', 400) + k('up', 400) + k('up', 400) + k('up', 400) + k('up', 400, 'melodies-u')
        + F('chosen', k('lsk', 900, 'chosen')) + '        sleep 1500\n        shot chosen-scroll\n' + k('lsk', 600, 'options')
        + F('save', k('2', 900, 'saved')) + k('end', 900))


FLOWS = {
    # the list: five alarms, never set; moving, round; Select opens alarm N's form; Cancel; End
    'alarms-list': flow('', pre=MENU + F('open', k('8', 900, 'list')) + F('move', k('down', 400, 'down')) + k('down', 400)
        + k('down', 400) + k('down', 400, 'down4') + k('down', 400, 'wrap') + k('up', 400, 'up') + k('3', 600, 'digit')
        + F('form', k('ok', 900, 'form')) + F('cancel', k('rsk', 900, 'cancel')) + k('down', 400) + k('lsk', 900, 'form2')
        + k('end', 900, 'end') + k('lsk', 600) + F('reopen', k('8', 900, 'reopen'))),

    # the form's fields one by one, down and round; the form scrolls; the choices of each picker
    # (Activation, Repeat, Snooze duration, Snooze repeat, Auto power-up) both ways and round;
    # the volume bars to both ends
    'alarms-form': flow(k('ok', 900, 'form') + k('down', 400, 'time') + k('down', 400, 'repeat') + k('down', 400, 'type')
        + k('down', 400, 'tone') + k('down', 400, 'volume') + k('down', 400, 'snooze') + k('down', 400, 'snooze-repeat')
        + k('down', 400, 'power-up') + F('wrap', k('down', 400, 'wrap')) + k('up', 400, 'wrap-up') + k('up', 400)
        + k('right', 400, 'r1') + k('right', 400, 'r2') + k('left', 400, 'l1') + k('left', 400, 'l2') + k('up', 400)
        + k('right', 400, 's1') + k('right', 400, 's2') + k('right', 400, 's3') + k('right', 400, 's4') + k('left', 400, 's5')
        + k('up', 400) + k('right', 400, 'd1') + k('right', 400, 'd2') + k('right', 400, 'd3') + k('right', 400, 'd4')
        + k('left', 400, 'd5') + k('up', 400) + F('volume', k('right', 400, 'v5')) + k('right', 400) + k('right', 400, 'v7')
        + k('right', 400, 'v7b') + k('left', 400) + k('left', 400) + k('left', 400) + k('left', 400) + k('left', 400) + k('left', 400, 'v1')
        + k('left', 400, 'v1b') + k('up', 400) + k('up', 400) + k('up', 400) + k('right', 400, 'rep1') + k('right', 400, 'rep2')
        + k('right', 400, 'rep3') + k('left', 400, 'rep4') + k('up', 400) + k('up', 400) + F('act', k('right', 400, 'act-on'))
        + k('left', 400, 'act-off') + k('left', 400, 'act-on2')),

    # the time: digits overwrite HH then MM (an hour past 23, minutes past 59); moving off the
    # field half typed; Save with the time; the list shows it
    'alarms-time': flow(k('ok', 900) + k('down', 400) + k('2', 300, 'h2') + k('9', 300, 'h29') + k('7', 300, 'm7') + k('7', 300, 'm77')
        + k('1', 300, 'm1') + k('3', 300, 'h13') + k('0', 300) + k('5', 300, 'h0905') + k('1', 300, 'again') + k('down', 400, 'half')
        + k('up', 400, 'half-back') + k('1', 300) + k('0', 300) + k('1', 300) + k('0', 300, 'h1010') + k('up', 400) + k('right', 400, 'on')
        + F('save', k('lsk', 600, 'save') + '        sleep 2400\n        shot list\n') + k('ok', 900, 'form-again')
        + k('down', 400, 'time-again') + k('rsk', 900, 'cancel') + k('end', 900, 'idle')),

    # Weekly: the Alarm day row (today boxed); its checkbox list; Daily; Once only
    'alarms-day': flow(k('ok', 900) + k('down', 400) + k('down', 400) + F('weekly', k('right', 400, 'weekly')) + F('day', k('down', 400, 'day'))
        + F('days', k('ok', 900, 'days')) + k('down', 400, 'days-d') + k('ok', 400, 'tick') + k('down', 400) + k('down', 400)
        + k('down', 400) + k('down', 400) + k('down', 400, 'days-scroll') + k('down', 400, 'days-wrap') + F('days-ok', k('lsk', 900, 'days-ok'))
        + k('ok', 900) + k('ok', 400) + k('down', 400) + k('ok', 400) + k('down', 400) + k('down', 400) + k('down', 400) + k('ok', 400, 'none')
        + k('lsk', 900, 'none-ok') + k('lsk', 600, 'day-lsk') + k('rsk', 600) + k('up', 400) + k('right', 400, 'daily')
        + k('right', 400, 'once') + k('right', 400) + k('down', 400) + k('ok', 900) + k('ok', 400) + k('rsk', 900, 'days-back')
        + k('up', 400) + k('right', 400) + k('right', 400) + k('lsk', 900, 'saved') + '        sleep 2400\n        shot list\n'),

    # the alarm rings at 10:09 on the idle screen: the popup, its sound, the light; Confirm stops
    # it and a Once only alarm turns itself off
    'alarms-ring': flow(SET1009 + lit(59000, SET1009) + '        shot before\n        record start ring\n' + F('ring', '        light 3000 10\n')
        + '        shot ring\n        sleep 2000\n        shot ring-5s\n' + F('confirm', k('lsk', 900, 'confirm')) + '        record stop\n'
        + k('end', 900, 'idle') + k('lsk', 600) + k('8', 900, 'list') + k('ok', 900, 'form')),

    # left ringing: the sound stops a minute on and the popup stays ("Now 10:10"), the light's
    # usual times from then; it rings again 5 minutes after the first (the snooze)
    'alarms-timeout': flow(SET1009 + lit(59000, SET1009) + '        light 120000 100\n        shot after-2min\n'
        + '        sleep 179000\n' + F('ring2', '        light 4000 10\n') + '        shot ring2\n        light 60000 100\n        shot after-ring2\n'),

    # the end of a ring left alone: its sound and the popup a minute on
    'alarms-stop': flow(SET1009 + lit(59000, SET1009) + '        record start start\n        sleep 5000\n        record stop\n'
        + '        sleep 52000\n        shot ring-57s\n' + F('stop', '        record start stop\n        sleep 6000\n        record stop\n')
        + '        shot ring-63s\n        sleep 4000\n        shot ring-67s\n'),

    # Snooze: the panel sleeps and the keypad locks; the ring 5 minutes on wakes it ("Now
    # 10:14"); End during that ring; the third ring; Confirm
    'alarms-snooze': flow(SET1009 + lit(59000, SET1009) + '        sleep 1500\n' + F('snooze', '        record start snooze\n' + k('rsk', 1500, 'snoozed') + '        record stop\n')
        + k('lsk', 600) + k('8', 900, 'list') + k('end', 900) + '        sleep 290000\n' + F('ring2', '        light 8000 10\n') + '        shot ring2\n'
        + F('end', '        record start end\n' + k('end', 1500, 'end') + '        record stop\n') + '        light 20000 100\n        shot end-20s\n'
        + '        sleep 280000\n        light 6000 10\n        shot ring3\n' + F('confirm', k('lsk', 900, 'confirm')) + k('end', 600, 'idle')),

    # an alarm ringing over another screen (the Alarms list): Snooze returns to it; Confirm
    'alarms-over': flow(SET1009 + k('lsk', 600) + k('8', 900) + k('down', 400) + lit(59000, SET1009 + k('lsk', 600) + k('8', 900) + k('down', 400)).replace('key end', 'key down')
        + F('ring', '        sleep 3000\n') + '        shot ring\n' + F('snooze', k('rsk', 900, 'snoozed')) + k('up', 400, 'list')),

    'alarms-type': flow(TYPE + lit(59000, TYPE) + '        record start ring\n' + F('ring', '        vib 4000 10\n')
        + '        shot ring\n' + k('lsk', 900, 'confirm') + '        record stop\n'),

    'alarms-tone': flow(TONE + lit(59000, TONE) + '        record start ring\n        sleep 6000\n        shot ring\n'
        + k('lsk', 900) + '        record stop\n'),

    # the form's view: a move keeps a top inside a field; a snooze field's change draws the form
    # again from the start of the field at its top
    'alarms-scroll': flow(k('ok', 900) + k('up', 400, 'power') + k('up', 400, 'reps') + k('right', 400, 'reps-r') + k('up', 400, 'snooze')
        + k('up', 400, 'vol') + k('down', 400) + k('down', 400) + k('down', 400, 'power2') + k('up', 400, 'reps2') + k('up', 400, 'snooze2')),
}


# ---------------------------------------------------------------- 3C: the guesses settled

IDLE = '        sleep 20000\n'
TIMEDATE = '        key lsk\n        sleep 600\n        key 9\n        sleep 600\n        key 3\n        sleep 600\n'


def set_clock(day, hh, mm):
    """Settings > Time and date from the idle screen: the time HH:MM, the date DD/06/2012, Save;
    End back to idle"""
    return (TIMEDATE + typ('%s %s %s %s' % (hh[0], hh[1], mm[0], mm[1]), 300) + k('down', 300) + k('down', 300)
            + typ('%s %s 0 6 2 0 1 2' % (day[0], day[1]), 300) + k('lsk', 2800) + k('end', 600))


FLOWS.update({
    # Snooze duration goes round: right from Off is 3 mins, left from 3 mins Off; Alarm day's
    # list left with nothing ticked: "No day selected" and the list again, Back keeps the days
    'alarms-checks': flow(k('ok', 900) + ''.join(k('down', 400) for _ in range(6)) + k('right', 400) + k('right', 400)
        + k('right', 400) + k('right', 400, 'off') + F('wrap', k('right', 400, 'wrap')) + k('left', 400, 'wrap-back')
        + k('left', 400, 'left') + k('down', 400, 'reps') + ''.join(k('up', 400) for _ in range(5)) + k('right', 400, 'weekly')
        + k('down', 400) + k('ok', 900, 'days') + ''.join(k('down', 400) for _ in range(4)) + k('ok', 400, 'unticked')
        + F('none', k('lsk', 2600, 'none')) + k('rsk', 900, 'back') + k('rsk', 900, 'cancel')),

})

AMPM = (TIMEDATE + k('down', 300) + k('right', 300) + k('lsk', 2800) + k('end', 600)
        + k('lsk', 600) + k('8', 900) + k('ok', 900) + k('right', 400) + k('down', 400, 'time')
        + k('1', 400) + k('3', 400, 'h13') + k('0', 400) + k('0', 400, 'h00') + k('1', 400) + k('0', 400, 'h10')
        + k('0', 400) + k('9', 400, 'm09') + F('ampm', k('right', 400, 'ampm')) + F('toggle', k('right', 400, 'pm'))
        + k('ok', 400, 'ok') + k('5', 400, 'digit') + k('star', 400, 'star') + k('left', 400, 'left')
        + k('right', 400, 'right') + k('down', 400, 'down') + k('up', 400, 'up') + k('lsk', 900, 'saved-am')
        + k('ok', 900) + k('down', 400) + k('right', 400) + k('right', 400) + k('right', 400, 'pm-again') + k('lsk', 900, 'saved-pm')
        + k('end', 900, 'idle'))

FLOWS.update({
    # 12 hours (Time and date's Time format saved): the Alarm time's hour typed past 12 and as
    # 00 (12, staying), AM / PM as a part after the minutes (right, OK and digits switch it, the
    # centre soft key the other one; the minutes typed move onto it), saved as AM ("10:09AM" in
    # the list), then as PM: 10:09 in the morning passes without a ring
    'alarms-ampm': flow(AMPM + lit(59000, elapsed(IDLE + AMPM)) + '        sleep 3000\n        shot no-ring\n', pre=IDLE),
})


def _days():
    """Daily and Weekly over several days: alarm 1 Daily at 10:09, alarm 2 Weekly (Friday, the
    day it was set) at 10:10; both ring on Friday 15; the clock moved to Saturday 16 at 10:08
    (Time and date's Save): the Daily rings at 10:09, the Weekly not at 10:10; moved to Friday 22
    at 10:08: both ring again"""
    s = (k('ok', 900) + k('right', 400) + k('down', 400) + typ('1 0 0 9') + k('down', 400) + k('right', 400)
         + k('right', 400, 'daily') + k('lsk', 900) + k('down', 400) + k('ok', 900) + k('right', 400) + k('down', 400)
         + typ('1 0 1 0') + k('down', 400) + k('right', 400, 'weekly') + k('lsk', 900, 'list') + k('end', 900))

    def ring(at, name, confirm=True):
        # End every 9 s until 1.2 s before `at` and once more then, then the ring's first 3 s
        nonlocal s
        t = elapsed(ALARMS + s)
        while at - 1200 - t > 9180:   # End at least every 9.2 s: the panel sleeps 15 s on
            s += '        sleep 9000\n' + k('end', 0)
            t += 9180
        s += '        sleep %d\n' % (at - 1200 - t) + k('end', 1020) + F(name, '        sleep 3000\n') + '        shot %s\n' % name
        if confirm:
            s += k('lsk', 900, name + '-confirm') + k('end', 600)

    ring(60000, 'fri-0909')
    ring(120000, 'fri-0910')
    for day, tag in (('16', 'sat'), ('22', 'fri22')):
        s += set_clock(day, '10', '08')
        saved = elapsed(ALARMS + s) - 600 - 180 - 2800 - 180   # Save's key
        ring(saved + 60000, tag + '-0909')
        ring(saved + 120000, tag + '-0910', confirm=tag != 'sat')
    return s + k('lsk', 600) + k('8', 900, 'end-list')


FLOWS.update({
    'alarms-days': flow(_days()),
})
