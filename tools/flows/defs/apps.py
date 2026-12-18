"""Wave 2H: Applications: the list, the Calculator, the Convertor with its
rate settings, the Timer, the Stopwatch and the Torch light.

The Timer and Stopwatch count only on an e1200-hle that enables the GP timer's interrupt (its
main has it).
"""

# keys for typing a calculator expression: + right, - left, x up, / down, = ok, . lsk
_CALC = {'+': 'right', '-': 'left', 'x': 'up', 'X': 'up', '/': 'down', '=': 'ok', '.': 'lsk', '*': 'star', '#': 'hash'}


def calc(expr, gap=0):
    """key steps for an expression typed on the calculator"""
    out = []
    for ch in expr:
        out.append('key %s' % _CALC.get(ch, ch))
        if gap:
            out.append('sleep %d' % gap)
    return '\n'.join(out)


FLOWS = {
    # the Applications list: opened with 7 from the menu, moving, the digits, Back, End
    'apps-list': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        frames all open
        key 7
        sleep 600
        frames stop
        shot list
        frames all move
        key down
        sleep 300
        frames stop
        shot down
        key up
        sleep 300
        key up
        sleep 300
        shot wrap
        key rsk
        sleep 600
        shot menu
        key ok
        sleep 600
        shot again
        key end
        sleep 600
        shot idle
    '''},

    # the Torch light: off, on, off, and the light throughout: while off it dims and sleeps as
    # any screen; on, it is at the brightest step and stays lit; Back and End leave it as usual
    'apps-torch': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        frames all open
        down 5
        light 60 1
        up 5
        sleep 540
        frames stop
        shot off
        light 11000 10
        shot off-dim
        frames all on
        key lsk
        sleep 600
        frames stop
        shot on
        light 16000 10
        shot on-16s
        key ok
        sleep 400
        shot ok
        light 3000 10
        key lsk
        light 600 10
        shot off-again
        key lsk
        light 300 10
        down rsk
        light 60 1
        up rsk
        light 540 10
        shot back
        down 5
        light 60 1
        up 5
        light 540 10
        shot reopened
        down end
        light 60 1
        up end
        light 540 10
        shot idle
        light 9300 10
        light 300 1
        light 5100 10
        light 200 1
    '''},
}

FLOWS.update({
    # the Stopwatch: Start, the digits counting (every frame), laps newest first, the list of laps
    # scrolling, pause and go on with OK, Stop (the last lap), Reset, Back
    'apps-stopwatch': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        frames all open
        key 4
        sleep 600
        frames stop
        shot open
        frames all start
        key lsk
        sleep 2500
        frames stop
        shot running
        frames all lap
        key lsk
        sleep 400
        frames stop
        shot lap1
        key lsk
        sleep 400
        key lsk
        sleep 400
        shot lap3
        key lsk
        sleep 400
        shot lap4
        frames all up
        key up
        sleep 300
        frames stop
        shot up
        key up
        sleep 300
        key up
        sleep 300
        shot up3
        key up
        sleep 300
        shot wrap
        key down
        sleep 300
        shot wrap-down
        frames all pause
        key ok
        sleep 1500
        frames stop
        shot paused
        frames all resume
        key ok
        sleep 700
        frames stop
        shot resumed
        frames all stop
        key rsk
        sleep 1000
        frames stop
        shot stopped
        key ok
        sleep 400
        shot stopped-ok
        frames all reset
        key lsk
        sleep 400
        frames stop
        shot reset
        key lsk
        sleep 1300
        shot again
        key rsk
        sleep 600
        shot stopped-again
        key rsk
        sleep 600
        shot back
        key 4
        sleep 600
        shot reopened
        key end
        sleep 600
        shot idle
    '''},
})

FLOWS.update({
    # the Timer: Set (the popup, typing HH:MM:SS), Start, counting down (every frame), pause and
    # go on with OK, Set while it runs, the time-out popup and OK
    'apps-timer': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        frames all open
        key 3
        sleep 600
        frames stop
        shot open
        frames all set
        key lsk
        sleep 600
        frames stop
        shot set
        frames all type
        key 1
        sleep 300
        frames stop
        shot typed-1
        key 2
        sleep 300
        key 3
        sleep 300
        shot typed-3
        key 4
        key 5
        key 6
        sleep 300
        shot typed-6
        key 7
        sleep 300
        shot typed-7
        key rsk
        sleep 600
        shot back
        key ok
        sleep 600
        shot set-ok
        key 0
        key 0
        key 0
        key 0
        key 1
        key 2
        sleep 300
        shot typed-12
        frames all start
        key lsk
        sleep 3000
        frames stop
        shot running
        frames all pause
        key ok
        sleep 1500
        frames stop
        shot paused
        frames all resume
        key ok
        sleep 1500
        frames stop
        shot resumed
        key lsk
        sleep 600
        shot set-running
        key rsk
        sleep 600
        shot set-back
        frames all timeout
        sleep 6000
        frames stop
        shot timeout
        light 3000 10
        shot timeout-later
        frames all ok
        key ok
        sleep 600
        frames stop
        shot ok
        key rsk
        sleep 600
        shot back-list
        key end
        sleep 600
        shot idle
    '''},
})

FLOWS.update({
    # the Timer's alert: what it plays and for how long, the vibrator, and OK stopping it
    'apps-timer-alert': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 3
        sleep 600
        key lsk
        sleep 600
        key 0
        key 0
        key 0
        key 0
        key 0
        key 3
        sleep 2000
        record start alert
        key lsk
        vib 40000 10
        shot ringing-40s
        key ok
        sleep 1000
        record stop
        shot ok
    '''},

    # the Timer running out while the panel sleeps (a 30 s timer, no key): the light, the popup
    'apps-timer-asleep': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 3
        sleep 600
        key lsk
        sleep 600
        key 0
        key 0
        key 0
        key 0
        key 3
        key 0
        sleep 300
        key lsk
        light 29000 10
        frames all ring
        light 2000 1
        frames stop
        shot ringing
        light 20000 10
        shot ringing-20s
        key ok
        light 600 10
        shot ok
        key end
        light 600 10
        shot idle
    '''},
})

FLOWS.update({
    # the Timer runs on behind other screens: back to the list, the time-out over it; then over the
    # idle screen after End; and opening the Timer again while it runs
    'apps-timer-bg': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 3
        sleep 600
        key lsk
        sleep 600
        key 0
        key 0
        key 0
        key 0
        key 0
        key 5
        sleep 300
        key lsk
        sleep 1000
        key rsk
        sleep 600
        shot list
        frames all ring-list
        sleep 4000
        frames stop
        shot ringing-list
        key ok
        sleep 600
        shot ok-list
        key 3
        sleep 600
        shot timer-again
        key lsk
        sleep 600
        key 0
        key 0
        key 0
        key 0
        key 0
        key 6
        sleep 300
        key lsk
        sleep 1000
        key end
        sleep 600
        shot idle
        frames all ring-idle
        sleep 5000
        frames stop
        shot ringing-idle
        key ok
        sleep 600
        shot ok-idle
        key lsk
        sleep 500
        key 7
        sleep 600
        key 3
        sleep 600
        key lsk
        sleep 600
        key 0
        key 0
        key 0
        key 0
        key 1
        key 0
        sleep 300
        key lsk
        sleep 1300
        key rsk
        sleep 1000
        frames all reopen
        key 3
        sleep 2000
        frames stop
        shot reopened
        sleep 7000
        shot reopened-rung
        key ok
        sleep 600
        shot reopened-ok
    '''},
})


def _calc_open():
    return '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 1
        sleep 700
'''


FLOWS.update({
    # the Calculator's keys, one at a time with every frame: a digit, the cursor keys (* left,
    # # right), the four operators on the 4-way key, =, the .() key's cycle, Clear and Clear held,
    # the cursor blinking; Back
    'apps-calc-keys': {'steps': _calc_open().replace('''        key 1
        sleep 700
''', '''        frames all open
        key 1
        sleep 700
        frames stop
''') + '''
        shot open
        frames all blink
        sleep 2000
        frames stop
        shot blink
        frames all digit
        key 1
        sleep 400
        frames stop
        shot one
        key 2
        key 3
        sleep 300
        frames all star
        key star
        sleep 600
        frames stop
        shot star
        key star
        sleep 300
        key star
        sleep 300
        shot star-start
        frames all hash
        key hash
        sleep 600
        frames stop
        shot hash
        key 9
        sleep 300
        shot insert
        key hash
        sleep 300
        key hash
        sleep 300
        shot hash-end
        frames all plus
        key right
        sleep 600
        frames stop
        shot plus
        key 4
        sleep 300
        key up
        sleep 300
        shot times
        key left
        sleep 300
        shot minus-replaces
        key down
        sleep 300
        shot divide
        key 5
        sleep 300
        frames all equals
        key ok
        sleep 800
        frames stop
        shot equals
        key 2
        sleep 300
        shot new-number
        key rsk
        sleep 300
        shot cleared
        frames all dot
        key lsk
        sleep 400
        frames stop
        shot dot
        key lsk
        sleep 300
        shot open-paren
        key lsk
        sleep 300
        shot close-paren
        key lsk
        sleep 300
        shot dot-again
        key 7
        key right
        key 8
        key star
        key star
        sleep 300
        shot mid
        frames all clear
        key rsk
        sleep 400
        frames stop
        shot clear-mid
        key hash
        key hash
        key rsk 1500
        sleep 400
        shot clear-held
        key rsk
        sleep 600
        shot back
        key 1
        sleep 700
        shot reopened
        key end
        sleep 600
        shot idle
    '''},
})


def _calc_answers(exprs):
    """each expression typed and answered (= then a shot); a new one starts with a digit, a
    leading minus after Clear held"""
    out = []
    for name, e in exprs:
        if e.startswith('-'):
            out.append('key rsk 1500\nsleep 300')
        out.append(calc(e.replace('(', '..').replace(')', '...')))
        out.append('key ok\nsleep 700\nshot %s' % name)
    return '\n'.join(out)


FLOWS.update({
    # the Calculator's answers: precedence, rounding to 5 decimals (half up on 15 digits), the
    # 15-character cut, going on from an answer, negative numbers, parentheses
    'apps-calc-math': {'steps': _calc_open() + _calc_answers([
        ('precedence', '12+3.5X2'), ('two-thirds', '2/3'), ('times-answer', 'X3'), ('seventh', '1/7'),
        ('quarter', '10/4'), ('half-up', '7/200000'), ('fifteen-digits', '1.49999/100000'),
        ('cut', '2/3+1234567890123'), ('cut-int', '123456789012345/7'), ('negative-zero', '-1/300000'),
        ('negative', '3-8'), ('long-negative', '-123456789012345'), ('largest', '99999999999999+1'),
        ('parentheses', '1X(2+3)'), ('third-times', '1/3X3'), ('point-one', '0.1+0.2'),
        ('big', '65536X65536'), ('tiny', '1/100000'), ('zero-over', '0/5'), ('minus-answer', '-5'),
    ]) + '''
        key end
        sleep 600
        shot idle
    '''},

    # the Calculator's popups: syntax errors, a division by zero, an overflow, the 15-character
    # and 5-decimal limits; how long they stay, and a key while one is up
    'apps-calc-errors': {'steps': _calc_open() + calc('5+') + '''
        key ok
        sleep 400
        shot syntax-trailing
        sleep 2000
        shot syntax-gone
''' + calc('1X..2+3') + '''
        key ok
        sleep 400
        shot syntax-paren
        frames all popup
        sleep 2200
        frames stop
        key rsk 1500
        sleep 300
''' + calc('1/0') + '''
        key ok
        sleep 400
        shot zero
        key right
        sleep 400
        shot key-in-popup
        key rsk 1500
        sleep 300
''' + calc('999999999999999+1') + '''
        key ok
        sleep 400
        shot overflow
        sleep 2200
        key rsk 1500
        sleep 300
''' + calc('123456789012345') + '''
        sleep 300
        shot fifteen
        key 6
        sleep 400
        shot sixteen
        sleep 2200
        shot sixteen-gone
        key rsk 1500
        sleep 300
''' + calc('1.12345') + '''
        sleep 300
        key 6
        sleep 400
        shot six-decimals
        sleep 2200
        shot six-decimals-gone
        key ok
        sleep 700
        shot answer
        key end
        sleep 600
        shot idle
    '''},

    # a long expression: two lines shown, the cursor's; moving back over the lines
    'apps-calc-long': {'steps': _calc_open() + calc('1234567890+1234567890+12345') + '''
        sleep 300
        shot two-lines
''' + calc('67890+1234567890') + '''
        sleep 300
        shot three-lines
        key ok
        sleep 700
        shot answer
''' + '\n'.join(['key star\nsleep 200'] * 18) + '''
        sleep 300
        shot back-18
''' + '\n'.join(['key star\nsleep 200'] * 18) + '''
        sleep 300
        shot back-36
        key 5
        sleep 300
        shot insert
        key end
        sleep 600
        shot idle
    '''},
})


def _conv_open(row):
    return '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 2
        sleep 700
        key %d
        sleep 700
''' % row


FLOWS.update({
    # the Convertor's list and its Length form: the unit pickers, typing a value (* the point),
    # the result, Reverse, the Options popup, Clear, Back
    'apps-conv-length': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        frames all list
        key 2
        sleep 700
        frames stop
        shot list
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot list-6
        key down
        sleep 300
        shot list-wrap
        frames all open
        key 2
        sleep 700
        frames stop
        shot length
        frames all unit
        key right
        sleep 300
        frames stop
        shot unit-right
        key left
        sleep 300
        key left
        sleep 300
        shot unit-left-wrap
        key right
        sleep 300
        frames all value
        key down
        sleep 400
        frames stop
        shot value
        frames all type
        key 1
        sleep 300
        frames stop
        shot typed-1
        key 2
        sleep 300
        shot typed-12
        key down
        sleep 300
        shot to-unit
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        shot to-km
        key down
        sleep 300
        shot down-wrap
        key down
        sleep 300
        shot down-wrap-2
        key up
        sleep 300
        key up
        sleep 300
        shot up
        frames all reverse
        key lsk
        sleep 600
        frames stop
        shot reversed
        key up
        sleep 300
        shot value-again
        key star
        sleep 300
        shot point
        key 5
        sleep 300
        shot point-5
        frames all options
        key lsk
        sleep 600
        frames stop
        shot options
        key 1
        sleep 600
        shot options-reverse
        key lsk
        sleep 600
        key 2
        sleep 600
        shot options-exit
        key 2
        sleep 700
        key down
        sleep 300
        key 9
        sleep 300
        key rsk
        sleep 300
        shot cleared
        key rsk
        sleep 300
        shot back-empty
        key 2
        sleep 700
        shot reopened
        key end
        sleep 600
        shot idle
    '''},
})


FLOWS.update({
    # Currency: the pickers' Options, Rate settings (the base currency, the rates list, editing a
    # rate), a conversion with a rate set
    'apps-conv-currency': {'steps': _conv_open(1) + '''
        shot currency
        frames all options
        key lsk
        sleep 600
        frames stop
        shot options
        frames all rates
        key 2
        sleep 800
        frames stop
        shot rates
        key down
        sleep 300
        shot rates-down
        key down
        sleep 300
        shot rates-down2
        key right
        sleep 300
        shot rates-right
        key up
        sleep 300
        key up
        sleep 300
        shot rates-top
        key right
        sleep 300
        shot base-right
        key left
        sleep 300
        shot base-left
        key down
        sleep 300
        frames all edit
        key lsk
        sleep 600
        frames stop
        shot rate-options
        key 1
        sleep 600
        shot rate-edit
        key rsk
        sleep 300
        shot rate-cleared
        key 2
        sleep 300
        key star
        sleep 300
        key 5
        sleep 300
        shot rate-typed
        key ok
        sleep 800
        shot rate-ok
        key lsk
        sleep 600
        key 2
        sleep 600
        shot rate-add
        key rsk
        sleep 600
        shot rate-add-back
        key rsk
        sleep 600
        shot rates-back
        key rsk
        sleep 600
        shot back
        key down
        sleep 300
        key 1
        key 0
        sleep 300
        shot ten
        key down
        sleep 300
        key right
        sleep 300
        shot to-gbp
        key end
        sleep 600
        shot idle
    '''},
})


def _theme_tour(downs):
    """Display > Theme (`downs` rows down, Save), then each application's screens in that theme"""
    return '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key 2
        sleep 600
''' + 'key down\nsleep 300\n' * downs + '''
        key lsk
        sleep 1500
        key end
        sleep 600
        key lsk
        sleep 500
        key 7
        sleep 600
        shot list
        key 1
        sleep 700
        key 1
        key 2
        key right
        key 3
        key star
        sleep 300
        shot calc
        key ok
        sleep 400
        shot calc-answer
        key down
        key 0
        key ok
        sleep 400
        shot calc-popup
        sleep 2000
        key end
        sleep 600
        key lsk
        sleep 500
        key 7
        sleep 600
        key 2
        sleep 700
        shot conv-list
        key 2
        sleep 700
        shot conv-length
        key down
        sleep 300
        key 5
        sleep 300
        shot conv-value
        key down
        sleep 300
        shot conv-unit2
        key up
        sleep 300
        key lsk
        sleep 600
        shot conv-options
        key rsk
        sleep 600
        key 6
        sleep 700
        key down
        sleep 300
        shot conv-temp
        key end
        sleep 600
        key lsk
        sleep 500
        key 7
        sleep 600
        key 3
        sleep 700
        shot timer
        key lsk
        sleep 600
        key 0
        key 0
        key 0
        key 0
        key 0
        key 3
        sleep 300
        shot timer-set
        key lsk
        sleep 1200
        shot timer-running
        sleep 3500
        shot timer-timeout
        key ok
        sleep 600
        key rsk
        sleep 600
        key 4
        sleep 700
        shot stopwatch
        key lsk
        sleep 600
        key lsk
        sleep 400
        key lsk
        sleep 400
        key lsk
        sleep 400
        key lsk
        sleep 400
        key up
        sleep 300
        shot stopwatch-laps
        key rsk
        sleep 400
        shot stopwatch-stopped
        key rsk
        sleep 600
        key 5
        sleep 700
        shot torch
        key end
        sleep 600
        shot idle
'''


FLOWS.update({
    # the applications in the other two themes (Display > Theme)
    'apps-theme-skyline': {'steps': _theme_tour(1)},
    'apps-theme-emerald': {'steps': _theme_tour(2)},
})


def _conv_cycle(row, n, value):
    """a category: its first unit with `value`, the second unit through all `n` units"""
    out = _conv_open(row) + 'key down\nsleep 300\n' + calc(value) + '\nsleep 200\nkey down\nsleep 300\nshot u0\n'
    for i in range(1, n):
        out += 'key right\nsleep 300\nshot u%d\n' % i
    return out


FLOWS.update({
    # every unit of Weight, Volume and Area from the first one, the factors' digits shown
    'apps-conv-weight': {'steps': _conv_cycle(3, 10, '123456') + '''
        key up
        sleep 300
        key up
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        shot from-ton-uk
        key down
        sleep 300
        shot ton-uk-value
        key end
        sleep 600
    '''},
    'apps-conv-volume': {'steps': _conv_cycle(4, 8, '7*5') + '''
        key down
        sleep 300
        key 2
        sleep 300
        shot edit-result
        key rsk
        sleep 300
        shot result-cleared
        key end
        sleep 600
    '''},
    'apps-conv-area': {'steps': _conv_cycle(5, 9, '1') + '''
        key end
        sleep 600
    '''},
    # Temperature: # the sign, -40, F to C, and C from F typed in the second value
    'apps-conv-temp': {'steps': _conv_open(6) + '''
        shot temp
        key down
        sleep 300
        frames all hash
        key hash
        sleep 300
        frames stop
        shot minus
        key 4
        key 0
        sleep 300
        shot minus-40
        key down
        sleep 300
        key right
        sleep 300
        shot to-f
        key down
        sleep 300
        key rsk
        key rsk
        key rsk
        sleep 300
        shot f-cleared
        key 1
        key 0
        key 0
        sleep 300
        shot f-100
        key hash
        sleep 300
        shot f-minus-100
        key star
        key 5
        sleep 300
        shot f-point
        key end
        sleep 600
        shot idle
    '''},
})


FLOWS.update({
    # Settings > Phone > Shortcuts: Right the Calculator, Left the Convertor; then from the idle
    # screen (wave 2J's targets, opened by 2A's idle keys)
    'apps-shortcuts': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 4
        sleep 600
        key 2
        sleep 600
''' + 'key down\nsleep 300\n' * 3 + 'key lsk\nsleep 600\n' + 'key down\nsleep 300\n' * 8 + '''
        key lsk
        sleep 1500
        key up
        sleep 300
        key lsk
        sleep 600
''' + 'key down\nsleep 300\n' * 11 + '''
        key lsk
        sleep 1500
        shot form
        key end
        sleep 600
        frames all right
        key right
        sleep 600
        frames stop
        shot calculator
        key end
        sleep 600
        frames all left
        key left
        sleep 700
        frames stop
        shot convertor
        key end
        sleep 600
        shot idle
    '''},
})


FLOWS.update({
    # the Calculator's popups' sound (the error popup's, as 1G's other alerts), with the keys'
    # tones around them
    'apps-calc-sound': {'steps': _calc_open() + calc('5/0') + '''
        sleep 2000
        record start divide
        frames all divide
        key ok
        sleep 600
        frames stop
        sleep 1900
        record stop
''' + calc('1234567890') + '\n' + calc('12345') + '''
        sleep 2000
        record start digits
        frames all digits
        key 6
        sleep 600
        frames stop
        sleep 1900
        record stop
        shot after
    '''},
})


# ---------------------------------------------------------------- 3C: Rate settings' Add and Delete

_RATES = _conv_open(1) + '''
        key lsk
        sleep 600
        key 2
        sleep 800
'''


def _add_rate(name_keys, rate, save='lsk', shot=None):
    """Options > Add on a rate row, a name by multi-tap (keys a space-separated list, one tap
    each; `_` waits for the letter to commit), down, the rate, then Save (lsk) or OK"""
    out = '''
        key lsk
        sleep 600
        key 2
        sleep 800
'''
    for k in name_keys.split():
        out += '        sleep 900\n' if k == '_' else '        key %s\n        sleep 150\n' % k
    out += '''
        sleep 900
        key down
        sleep 300
'''
    for ch in rate:
        out += '        key %s\n        sleep 150\n' % ('star' if ch == '.' else ch)
    out += '        key %s\n        sleep 2600\n' % save
    if shot:
        out += '        shot %s\n' % shot
    return out


FLOWS.update({
    # Rate settings > Add (apps-conv-currency left it): the base row's Options (Add alone), Add
    # from a rate row (the list scrolled to its end, the new row's name and rate fields, the
    # editor's title bar while the name is focused), OK and Save with something missing
    # ("Invalid entry value"), the name's Options, typing, the rate, Save ("Saved", the list on
    # the new row), its Options (Edit, Add, Delete), Delete's question (No, then Yes: "Deleted",
    # the list on the base row), a name that exists ("Already exists"), Cancel, a long name and
    # a long rate, and the new currency in the Currency converter's pickers
    'apps-conv-rate-add': {'steps': _RATES + '''
        shot rates
        frames all base-opts
        key lsk
        sleep 600
        frames stop
        shot base-opts
        key rsk
        sleep 600
        key down
        sleep 300
        key lsk
        sleep 600
        shot opts
        frames all add
        key 2
        sleep 800
        frames stop
        shot add
        frames all ok-empty
        key ok
        sleep 2600
        frames stop
        shot ok-empty
        key lsk
        sleep 600
        shot name-opts
        key down
        sleep 300
        shot name-opts-down
        key rsk
        sleep 600
        shot name-opts-back
        frames all typing
        key 2
        sleep 300
        shot typing-a
        sleep 900
        shot typed-a
        key 2
        sleep 150
        key 2
        sleep 300
        shot typing-b
        sleep 900
        frames stop
        shot typed-ab
        frames all rate
        key down
        sleep 600
        frames stop
        shot rate
        frames all rate-ok-empty
        key ok
        sleep 2600
        frames stop
        shot rate-ok-empty
        frames all rate-typing
        key 2
        sleep 300
        key star
        sleep 300
        key 5
        sleep 300
        frames stop
        shot rate-typed
        frames all up
        key up
        sleep 600
        frames stop
        shot up
        key down
        sleep 300
        shot down
        frames all save
        key lsk
        sleep 600
        shot saving
        sleep 2000
        frames stop
        shot saved
        key lsk
        sleep 600
        shot new-opts
        frames all delete
        key 3
        sleep 600
        frames stop
        shot delete-ask
        key rsk
        sleep 600
        shot delete-no
        key lsk
        sleep 600
        key 3
        sleep 600
        frames all delete-yes
        key lsk
        sleep 600
        shot deleted
        sleep 2000
        frames stop
        shot deleted-list
        key down
        sleep 300
        key lsk
        sleep 600
        key 2
        sleep 800
        key 4
        sleep 900
        key 2
        sleep 150
        key 2
        sleep 900
        key 7
        sleep 900
        shot gbp
        key down
        sleep 300
        key 3
        sleep 300
        frames all exists
        key lsk
        sleep 2600
        frames stop
        shot exists
        key up
        sleep 300
        key rsk
        sleep 150
        key rsk
        sleep 150
        key rsk
        sleep 300
        shot cleared
        key down
        sleep 300
        key rsk
        sleep 300
        shot rate-cleared
        key up
        sleep 300
        frames all cancel
        key rsk
        sleep 600
        frames stop
        shot cancelled
        key lsk
        sleep 600
        key 2
        sleep 800
        frames all long
        key 2
        sleep 200
        key 3
        sleep 200
        key 4
        sleep 200
        key 5
        sleep 200
        key 6
        sleep 200
        key 7
        sleep 200
        key 8
        sleep 200
        key 9
        sleep 200
        key 2
        sleep 200
        key 3
        sleep 200
        key 4
        sleep 200
        key 5
        sleep 1000
        frames stop
        shot long-name
        key left
        sleep 300
        shot long-left
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        shot long-left5
        key down
        sleep 300
        shot long-name-off
''' + ''.join('        key %s\n        sleep 150\n' % k for k in '1234567890123456') + '''
        sleep 300
        shot long-rate
        frames all ok-save
        key ok
        sleep 2600
        frames stop
        shot long-saved
        key up
        sleep 300
        shot long-up
        key rsk
        sleep 600
        shot currency
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        key right
        sleep 300
        shot krw
        key right
        sleep 300
        shot added
        key right
        sleep 300
        shot wrap
        key left
        sleep 300
        key down
        sleep 300
        key 2
        sleep 300
        key down
        sleep 300
        shot converted
        key end
        sleep 600
        shot idle
    '''},

    # Rate settings fills up: fourteen currencies added (OK and Save), then Add answers
    # "Unable to add rate. Exchange rate list full. Delete some items", from a rate row and from
    # the base row; one deleted, Add works again
    'apps-conv-rate-full': {'steps': _RATES + '''
        key down
        sleep 300
''' + ''.join(_add_rate(' '.join([str(k)] * n), str(i + 2),
                        'ok' if i % 2 else 'lsk', 'added%d' % (i + 1) if i in (0, 1, 12, 13) else None)
              for i, (k, n) in enumerate([(k, n) for n in (1, 2) for k in range(2, 10)][:14])) + '''
        frames all full
        key lsk
        sleep 600
        key 2
        sleep 800
        frames stop
        shot full
        sleep 2000
        shot full-gone
        key down
        sleep 300
        shot base
        key lsk
        sleep 600
        key 1
        sleep 800
        shot full-base
        sleep 2000
        key up
        sleep 300
        key lsk
        sleep 600
        key 3
        sleep 600
        key lsk
        sleep 2600
        shot deleted
        key up
        sleep 300
        key lsk
        sleep 600
        key 2
        sleep 800
        shot add-again
        key end
        sleep 600
        shot idle
    '''},
})


FLOWS.update({
    # the Stopwatch's lap limit: Record 50 times; the 50th Record stops it as Stop does (the
    # count shown is lap 50 and stays, Reset / Back); the laps scroll and wrap; Reset
    'apps-stopwatch-laps': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 4
        sleep 600
        key lsk
        sleep 1000
''' + '        key lsk\n        sleep 200\n' * 48 + '''
        shot lap48
        frames all lap49
        key lsk
        sleep 400
        frames stop
        shot lap49
        frames all lap50
        key lsk
        sleep 1000
        frames stop
        shot lap50
        key down
        sleep 300
        shot down
        key up
        sleep 300
        key up
        sleep 300
        shot wrap
        key ok
        sleep 300
        shot ok
        key star
        sleep 300
        shot star
        frames all reset
        key lsk
        sleep 600
        frames stop
        shot reset
        key lsk
        sleep 1000
        shot again
        key end
        sleep 600
    '''},
})


FLOWS.update({
    # the Timer's longest time: hours up to 99, minutes and seconds past 59 give 59 and stay to
    # be typed again; 99:59:59 runs; Set over a running timer starts at 00:00:00, and Start with
    # nothing set does nothing; 24 hours and a minute part typed again
    'apps-timer-max': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 7
        sleep 600
        key 3
        sleep 600
        key lsk
        sleep 600
        frames all type
        key 9
        sleep 300
        shot h9
        key 9
        sleep 300
        shot h99
        key 9
        sleep 300
        shot m9
        key 9
        sleep 300
        frames stop
        shot m99
        key 5
        sleep 300
        key 9
        sleep 300
        shot m59
        key 9
        sleep 300
        key 9
        sleep 300
        shot s99
        frames all start
        key lsk
        sleep 2500
        frames stop
        shot started
        key lsk
        sleep 600
        shot set-again
        frames all zero
        key lsk
        sleep 1000
        frames stop
        shot zero
        key 2
        sleep 300
        key 4
        sleep 300
        key 6
        sleep 300
        key 0
        sleep 300
        shot m60
        key 0
        sleep 300
        key 0
        sleep 300
        shot m00
        key ok
        sleep 2500
        shot started2
        key end
        sleep 600
    '''},
})
