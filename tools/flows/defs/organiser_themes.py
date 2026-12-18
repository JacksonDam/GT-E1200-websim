"""2F, 2G, 2I in the other two themes (Display > Theme: Skyline, Emerald): the Calendar, Memo and
Alarms screens, each a tour of what they draw. Flows calendar-theme-*, memo-theme-*,
alarms-theme-*.
"""


def k(key, wait, name=None):
    return '        key %s\n        sleep %d\n' % (key, wait) + ('        shot %s\n' % name if name else '')


def theme(downs):
    """Settings > Display > Theme, `downs` rows down, Save; then the idle screen and the menu"""
    return ('        sleep 20000\n' + k('lsk', 500) + k('9', 600) + k('2', 600) + k('2', 600) + k('down', 300) * downs
            + k('lsk', 1500) + k('end', 900) + k('lsk', 600))


def typ(keys, gap=200):
    return ''.join(k(c, gap) for c in keys.split())


CALENDAR = (k('3', 900, 'month') + k('right', 400, 'cursor') + k('up', 400) + k('up', 400) + k('up', 400, 'title')
            + k('down', 400) + k('lsk', 600, 'options') + k('right', 600, 'goto') + k('2', 900, 'date') + k('3', 300, 'typing')
            + k('rsk', 600) + k('lsk', 600) + k('2', 900, 'start') + k('rsk', 600) + k('lsk', 600) + k('1', 600) + k('2', 600)
            + typ('0 1 0 1 1 9 7 1') + k('lsk', 900, 'jan1971') + k('left', 600, 'limit'))

MEMO = (k('6', 900, 'empty') + k('lsk', 900) + typ('4 6 6 3') + k('ok', 600, 'saved') + k('down', 2200)
        + k('lsk', 600) + k('2', 900) + typ('8 4 3') + k('ok', 2800, 'list') + k('down', 400, 'list-down')
        + k('ok', 900, 'view') + k('lsk', 600, 'view-options') + k('rsk', 600) + k('rsk', 600) + k('lsk', 600, 'options')
        + k('4', 600, 'sub') + k('1', 900, 'multi') + k('ok', 400, 'tick') + k('lsk', 600, 'delete-q') + k('rsk', 600)
        + k('rsk', 600) + k('lsk', 600) + k('2', 900) + k('ok', 600, 'empty-save'))

ALARMS = (k('8', 900, 'list') + k('ok', 900, 'form') + k('right', 400, 'on') + k('down', 400, 'time') + typ('1 0 0 9')
          + k('down', 400)
          + k('right', 400, 'weekly') + k('down', 400, 'day') + k('down', 400, 'type') + k('down', 400, 'tone')
          + k('down', 400, 'volume') + k('down', 400, 'snooze') + k('left', 400, 'snooze-off') + k('ok', 900, 'saved') + k('end', 900)
          + k('end', 9000) + k('end', 9000) + k('end', 9000) + '        sleep 4000\n        shot ring\n        sleep 61000\n        shot ring-now\n')

FLOWS = {}
for i, name in ((1, 'skyline'), (2, 'emerald')):
    FLOWS['calendar-theme-' + name] = {'steps': theme(i) + CALENDAR}
    FLOWS['memo-theme-' + name] = {'steps': theme(i) + MEMO}
    FLOWS['alarms-theme-' + name] = {'steps': theme(i) + ALARMS}


# the 12-hour clock and the YYYY/MM/DD date (Settings > Time and date) on the three apps: an
# alarm set at 10:09 in 24 hours, then the formats changed; the list, the form, a memo's date,
# Go to date, and the ringing popup
FORMATS = ('        sleep 20000\n' + k('lsk', 600) + k('8', 900) + k('ok', 900) + k('right', 400) + k('down', 400) + typ('1 0 0 9')
           + k('lsk', 900) + k('end', 900) + k('lsk', 600) + k('9', 600) + k('3', 600) + k('down', 300) + k('right', 300)
           + k('down', 300) + k('down', 300) + k('right', 300) + k('lsk', 2800) + k('end', 900)
           + k('lsk', 600) + k('8', 900, 'list') + k('ok', 900, 'form') + k('down', 400, 'time') + k('1', 300, 'typed') + k('rsk', 900)
           + k('end', 900) + k('lsk', 600) + k('6', 900) + k('lsk', 900) + typ('2') + k('ok', 2800) + k('ok', 900, 'memo-view')
           + k('end', 900) + k('lsk', 600) + k('3', 900) + k('lsk', 600) + k('1', 600) + k('2', 900, 'goto') + k('rsk', 600)
           + k('end', 900))
# Time and date's Save set the clock back to 10:08:00 at 32.5 s: the alarm rings at 92.5 s
FLOWS['alarms-formats'] = {'steps': FORMATS + k('end', 9000) * 4 + '        sleep 1500\n        shot ring\n        sleep 61000\n        shot ring-now\n'}
