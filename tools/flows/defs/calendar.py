"""2F Calendar: the month view, week numbers, moving through days, months and years, going to a
date, the starting day.

Every flow boots (the idle screen at 15.24 s) and opens the main menu's Calendar (3): the month
view on today, Friday 15 June 2012. Steps are written with k(): a key, the time after it, and a
shot; F() wraps steps in a `frames all` record.
"""

MENU = '''
        sleep 20000
        key lsk
        sleep 600
'''
CAL = MENU + '''
        key 3              # Calendar: the month view on today
        sleep 900
'''


def flow(steps, pre=CAL, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def k(key, wait, name=None):
    return '        key %s\n        sleep %d\n' % (key, wait) + ('        shot %s\n' % name if name else '')


def F(name, steps):
    return '        frames all %s\n' % name + steps + '        frames stop\n'


def goto(digits, name=None, ok=True):
    """Options > Go to > Date, the digits, OK"""
    out = k('lsk', 600) + k('1', 600) + k('2', 600)
    for d in digits:
        out += k(d, 200)
    return out + (k('lsk', 600, name) if ok else '')


FLOWS = {
    # the month view: opening, a day each way, a week each way, Back and opening again on today
    'calendar-month': flow('', pre=MENU + F('open', k('3', 900)) + '        shot month\n'
        + F('move', k('right', 400, 'right') + k('down', 400, 'down')) + k('left', 400, 'left') + k('up', 400, 'up')
        + k('left', 400, 'left2') + k('left', 400, 'left3') + k('up', 400, 'up2') + k('up', 400, 'up3')
        + F('back', k('rsk', 900, 'back')) + F('reopen', k('3', 900, 'reopen')) + k('end', 900, 'end')),

    # across months: down from the last week (28 June to 5 July, a six-week month), up out of a
    # month shows the month in the title with arrows and no cursor; there up moves on, down comes
    # back, left and right move a month; left from the 1st into the month before
    'calendar-cross': flow(k('down', 400) + k('down', 400) + F('next', k('down', 400, 'jul5')) + F('title', k('up', 400, 'title'))
        + k('star', 400, 'title-star') + k('down', 400, 'title-down') + k('up', 400, 'title2') + F('title-up', k('up', 400, 'jun28'))
        + k('down', 400, 'jul5b') + k('up', 400) + k('left', 400, 'title-left') + k('left', 400, 'title-left2')
        + k('right', 400, 'title-right') + k('down', 400, 'may5') + k('left', 400) + k('left', 400) + k('left', 400)
        + k('left', 400, 'may2') + k('left', 400, 'may1') + F('prev', k('left', 400, 'apr30')) + k('right', 400, 'may1b')
        + k('up', 400, 'title-may') + k('lsk', 600, 'title-opts') + k('rsk', 600) + k('ok', 600, 'title-ok') + k('rsk', 600)
        + k('up', 400, 'apr24')),

    # Options (OK opens them too), Go to's submenu, Today, Date: the popup on the cursor's date,
    # digits typed a part at a time, OK
    'calendar-goto': flow(k('right', 400) + k('right', 400) + F('options', k('lsk', 600, 'options')) + k('down', 400, 'options-d')
        + F('sub', k('up', 400) + k('right', 600, 'goto')) + k('down', 400, 'goto-d') + k('left', 600, 'goto-left')
        + k('rsk', 600, 'options-back') + k('ok', 600, 'ok-options') + k('1', 600) + F('today', k('1', 900, 'today'))
        + k('right', 400) + k('right', 400) + k('lsk', 600) + k('1', 600) + F('date', k('2', 900, 'date'))
        + F('typing', k('2', 300, 'd2') + k('5', 300, 'd25') + k('1', 300, 'm1') + k('2', 300, 'm12') + k('2', 300, 'y2'))
        + k('0', 300, 'y20') + k('1', 300, 'y201') + k('3', 300, 'y2013') + k('4', 300, 'y-again') + F('go', k('lsk', 900, 'went'))
        + k('end', 900, 'idle')),

    # the date popup's own rules: a day past the month's last is its last and stays to be typed
    # again; 00 is 01; a month past 12 is 12; the year is held to 1971-2098; the day is held to
    # the month once the year is typed; a part half typed counts as typed; Back closes it
    'calendar-date': flow(k('lsk', 600) + k('1', 600) + k('2', 600, 'open') + k('3', 300, 'd3') + k('1', 300, 'd31')
        + k('9', 300, 'd9') + k('9', 300, 'd99') + k('0', 300, 'd0') + k('0', 300, 'd00') + k('0', 300) + k('2', 300, 'd02')
        + k('1', 300, 'm1') + k('3', 300, 'm13') + k('0', 300, 'm0') + k('0', 300, 'm00') + k('2', 300, 'm2') + k('5', 300, 'm25')
        + k('0', 300) + k('2', 300, 'm02') + k('1', 300, 'y1') + k('9', 300, 'y19') + k('6', 300, 'y196') + k('9', 300, 'y1969')
        + k('2', 300) + k('1', 300) + k('0', 300) + k('0', 300, 'y2100') + k('2', 300) + k('0', 300) + k('1', 300) + k('3', 300, 'y2013')
        + k('lsk', 900, 'feb2013') + k('lsk', 600) + k('1', 600) + k('2', 600) + k('3', 300) + k('0', 300) + k('0', 300)
        + k('2', 300, 'd30m02') + k('2', 300) + k('0', 300) + k('1', 300) + k('2', 300, 'd30y2012') + k('rsk', 600, 'back')
        + k('lsk', 600) + k('1', 600) + k('2', 600) + k('7', 300, 'half') + k('lsk', 900, 'half-went')
        + k('lsk', 600) + k('1', 600) + k('2', 600) + k('0', 300) + k('lsk', 900, 'zero-went')),

    # a digit on the month view opens Go to date with it typed; Back; End from the popup
    'calendar-digit': flow(k('down', 400) + F('digit', k('7', 900, 'digit7')) + k('rsk', 600, 'back') + k('0', 600, 'digit0')
        + k('9', 300, 'digit09') + k('lsk', 900, 'went') + k('4', 600, 'digit4') + k('rsk', 600) + k('3', 600, 'digit3')
        + k('1', 300, 'digit31') + k('rsk', 600) + k('1', 600, 'digit1') + k('rsk', 600) + k('2', 600, 'digit2')
        + k('end', 900, 'end')),

    # the range: 1 January 1971 and 31 December 2098 are the ends; going past them says so
    # (string 321) and a key closes the popup without acting
    'calendar-limits': flow(goto('01011971', 'jan1971') + F('limit', k('left', 600, 'left')) + F('close', k('up', 600, 'close'))
        + k('up', 400, 'title') + k('up', 600, 'title-up') + k('right', 600, 'closed') + k('left', 600, 'title-left')
        + k('down', 600, 'closed2') + k('down', 400, 'jan1') + goto('31122098', 'dec2098') + k('right', 600, 'right')
        + '        sleep 2500\n        shot gone\n' + k('down', 600, 'down') + k('up', 400, 'dec24') + k('up', 400) + k('up', 400)
        + k('up', 400) + k('up', 400, 'title2098') + k('right', 600, 'title-right')),

    # the starting day: Monday or Sunday (the list opens on the other one); the week numbers
    # follow it ("W 1", "W53")
    'calendar-start': flow(k('lsk', 600) + F('list', k('2', 900, 'list')) + k('down', 400, 'list-d') + k('up', 400)
        + F('save', k('lsk', 900, 'sunday')) + k('left', 400) + k('left', 400) + k('right', 400, 'sun-mon') + k('left', 400, 'sun')
        + k('left', 400, 'sat') + goto('01012013', 'jan2013') + k('left', 400, 'dec2012') + goto('27122015', 'dec2015')
        + k('right', 400, 'dec2015-mon') + k('lsk', 600) + k('2', 900, 'list2') + k('rsk', 900, 'cancel')
        + k('lsk', 600) + k('2', 900) + k('lsk', 900, 'monday') + k('left', 400, 'mon-sun') + goto('01012013', 'jan2013-mon')
        + goto('03012010', 'jan2010-mon') + k('right', 400, 'jan2010-w1')),
}
