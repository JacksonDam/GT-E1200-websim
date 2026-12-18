"""Block 1E: the text editor, through Memo > Create (main menu: right from Messages is Memo).

Every flow boots (the idle screen at 15.24 s), opens the main menu, Memo, and Create: the editor
for a 70-character memo, T9 on in English, sentence case (T9 Ab).
"""

MEMO = '''
        sleep 20000
        key lsk
        sleep 600
        key right
        sleep 400
        key ok             # Memo: the empty list
        sleep 900
'''

EDIT = MEMO + '''
        key lsk            # Create: the editor
        sleep 900
'''


def flow(steps, pre=EDIT, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def presses(key, n, gap=60, tag=None):
    """a key pressed n times within the multi-tap time-out, a shot after each press"""
    out = []
    for i in range(n):
        out.append('key %s' % key)
        out.append('sleep %d' % gap)
        out.append('shot %s%02d' % (tag or 'k' + key + '-', i + 1))
    return '\n'.join(out) + '\n'


FLOWS = {
    # the empty Memo list, the editor, Back to the list and again
    'text-memo': flow('''
        shot list
        frames start open
        key lsk
        sleep 900
        frames stop
        shot editor
        sleep 600
        shot blink
        key rsk            # Back: the list
        sleep 900
        shot back
        key lsk
        sleep 900
        shot again
    ''', pre=MEMO),

    # input modes: # cycles T9 Ab, ab, AB, 123; long # switches T9 off (Abc, abc, ABC, 123) and on
    'text-modes': flow('''
        frames start modes
        shot t9Ab
        key hash
        sleep 600
        shot t9ab
        key hash
        sleep 600
        shot t9AB
        key hash
        sleep 600
        shot n123
        key hash
        sleep 600
        shot t9Ab-again
        key hash 1500      # T9 off
        sleep 800
        shot Abc
        key hash
        sleep 600
        shot abc
        key hash
        sleep 600
        shot ABC
        key hash
        sleep 600
        shot n123-mt
        key hash 1500      # in 123 nothing changes
        sleep 800
        shot n123-long
        key hash
        sleep 600
        shot Abc-again
        key hash
        sleep 600
        key hash 1500      # T9 on from abc: T9 ab
        sleep 800
        frames stop
        shot t9ab-on
    '''),

    # multi-tap (T9 off: Abc): a character waits inverted for the time-out, then commits and the
    # case goes to abc; another key commits at once; the cursor blinks; key 1's punctuation;
    # a sentence's end and a space bring Abc back; key 0 is space, 0, new line; a held key types
    # its digit; Clear and held Clear
    'text-multitap': flow('''
        key hash 1500
        sleep 800
        frames start timeout
        key 4
        sleep 100
        shot g
        key 4
        sleep 100
        shot h
        sleep 2000
        shot h-committed
        key 4
        sleep 100
        key 3
        sleep 100
        shot gd
        sleep 2000
        frames stop
        key 1
        sleep 100
        key 1
        sleep 100
        key 1
        sleep 100
        key 1
        sleep 100
        shot bang
        sleep 1500
        shot bang-committed
        key 0
        sleep 100
        shot space
        key 0
        sleep 100
        shot zero
        key 0
        sleep 100
        shot newline
        sleep 1500
        shot newline-committed
        key 2
        sleep 1500
        shot capital
        frames start long
        key 5 1500
        sleep 600
        frames stop
        shot held5
        key rsk
        sleep 600
        shot clear1
        key rsk
        sleep 600
        shot clear2
        frames start clearall
        key rsk 1500
        sleep 800
        frames stop
        shot cleared
        key 7
        sleep 1500
        shot after-clear
    '''),

    # every multi-tap key through its list and round again (abc)
    'text-multitap-keys': flow(
        'key hash 1500\nsleep 800\nkey hash\nsleep 800\n' +
        ''.join(presses(k, n, gap=200) + 'sleep 1500\nkey rsk 1500\nsleep 800\n'
                for k, n in [('1', 16), ('2', 5), ('3', 5), ('4', 5), ('5', 5), ('6', 5),
                             ('7', 6), ('8', 5), ('9', 6), ('0', 4)])),
}


def word(keys):
    """multi-tap: different keys in a row, each committing the one before"""
    return ''.join('key %s\nsleep 60\n' % k for k in keys)


FLOWS.update({
    # lines: words wrap at spaces, the field fills (70), the cursor moves by character and line
    'text-wrap': flow(
        'key hash 1500\nsleep 800\nframes start typing\n' +
        ''.join(word(w) + 'sleep 200\nshot w%02d\n' % (i + 1) for i, w in enumerate(
            ['23456', '0', '789', '0', '2345', '0', '6789', '0', '23', '0', '456789', '0', '2345678', '0',
             '9', '0', '2345', '0', '67', '0', '89234', '0', '5678', '0', '92345', '0', '6789234']))
        + '''
        frames stop
        sleep 1000
        key left
        sleep 300
        shot left1
        key left
        sleep 100
        key left
        sleep 100
        key left
        sleep 300
        shot left4
        key up
        sleep 300
        shot up1
        key up
        sleep 300
        shot up2
        key up
        sleep 300
        shot up3
        key up
        sleep 300
        shot up4
        key right
        sleep 300
        shot right1
        key down
        sleep 300
        shot down1
        key down
        sleep 300
        shot down2
        key down
        sleep 300
        shot down3
        key down
        sleep 300
        shot down4
        key 2
        sleep 1200
        shot full
    '''),

    # a word longer than a line breaks where the line is full; new lines; more lines than the
    # area shows scroll (123: digits; key 0 three times for a new line in Abc)
    'text-lines': flow('''
        key hash 1500
        sleep 800
        key hash
        sleep 300
        key hash
        sleep 300
        key hash
        sleep 300
    ''' + word('1234567890123456789012345') + '''
        sleep 300
        shot long
        key hash
        sleep 300
    ''' + ''.join('key 0\nsleep 60\nkey 0\nsleep 60\nkey 0\nsleep 1000\nkey %d\nsleep 1000\nshot nl%d\n' % (i + 2, i + 1)
                  for i in range(7)) + '''
        key up
        sleep 300
        shot up1
        key up
        sleep 300
        shot up2
        key up
        sleep 300
        key up
        sleep 300
        key up
        sleep 300
        shot up5
        key up
        sleep 300
        key up
        sleep 300
        key up
        sleep 300
        shot up8
        key down
        sleep 300
        shot down1
    '''),

    # the symbol picker: pages (down, up, wrapping), symbols by digit, key 0, Clear, OK and
    # Cancel (which puts the text back)
    'text-symbols': flow('''
        frames start sym
        key star
        sleep 600
        shot p1
        key down
        sleep 400
        shot p2
        key down
        sleep 400
        shot p3
        key down
        sleep 400
        shot p4
        key down
        sleep 400
        shot p5
        key down
        sleep 400
        shot p1-again
        key up
        sleep 400
        shot p5-up
        key 5
        sleep 400
        shot sel5
        key 7
        sleep 400
        shot sel7
        key 0
        sleep 400
        shot zero
        key up
        sleep 400
        key 9
        sleep 400
        shot sel9
        key ok
        sleep 600
        shot ok
        key star
        sleep 600
        shot again
        key down
        sleep 400
        key down
        sleep 400
        key down
        sleep 400
        key 1
        sleep 400
        shot euro
        key rsk
        sleep 400
        shot clear1
        key rsk
        sleep 400
        key rsk
        sleep 400
        key rsk
        sleep 400
        key rsk
        sleep 400
        shot clear-all
        key rsk
        sleep 600
        shot cancel
        key star
        sleep 600
        key 1
        sleep 400
        key lsk
        sleep 600
        shot lsk-ok
        key star
        sleep 600
        key 9
        sleep 400
        key ok
        sleep 600
        frames stop
        shot newline
    '''),
})


NL = 'key 0\nsleep 60\nkey 0\nsleep 60\nkey 0\nsleep 900\n'

FLOWS.update({
    # the scroll bar: one letter a line, 6 to 24 lines, then up through them to the top
    'text-scroll': flow(
        'key hash 1500\nsleep 800\nkey 2\nsleep 900\n' +
        ''.join(NL + 'key %d\nsleep 900\n' % (2 + i % 8) + ('shot n%02d\n' % (i + 2) if i >= 3 else '')
                for i in range(23)) +
        ''.join('key up\nsleep 300\nshot up%02d\n' % (i + 1) for i in range(24))),
})


FLOWS.update({
    # every symbol once, each through the picker and OK: the counter shows what each costs
    # (rows wrap; the field holds 70)
    'text-symbols-all': flow(''.join(
        'key star\nsleep 500\n' + 'key down\nsleep 300\n' * p + 'key %d\nsleep 300\nkey ok\nsleep 500\nshot p%dk%d\n' % (k, p + 1, k)
        for p in range(5) for k in range(1, 10))),
})


FLOWS.update({
    # the editor's Options (Memo: Save, Writing options, Exit); Writing options (also held *):
    # Input method and Writing language, their lists; Polski, then Abc from the input methods
    'text-options': flow('''
        key lsk
        sleep 700
        shot options
        key down
        sleep 400
        shot options-2
        key lsk
        sleep 600
        shot writing
        key lsk
        sleep 700
        shot input-method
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
        shot input-method-6
        key down
        sleep 300
        shot input-method-7
        key down
        sleep 300
        shot input-method-8
        key down
        sleep 300
        shot input-method-wrap
        key rsk
        sleep 600
        shot back-writing
        key down
        sleep 400
        key lsk
        sleep 700
        shot language
        key down
        sleep 400
        shot language-2
        key rsk
        sleep 600
        key rsk
        sleep 600
        shot back-editor
        key star 1500
        sleep 700
        shot held-star
        key down
        sleep 400
        key lsk
        sleep 700
        key down
        sleep 400
        frames start polski
        key lsk
        sleep 400
        shot polski
        sleep 2000
        frames stop
        shot polski-later
        key 2
        sleep 1200
        shot pl-t9-2
        key star 1500
        sleep 700
        key lsk
        sleep 700
        shot pl-input-method
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key lsk
        sleep 400
        shot pl-abc
        sleep 1800         # not 2000: the cursor's change falls within 2 ms of the next key
        shot pl-abc-later
        key lsk
        sleep 700
        key down
        sleep 300
        key down
        sleep 300
        shot options-exit
        key lsk
        sleep 900
        shot exit
    '''),
})


POLSKI = '''
        key star 1500
        sleep 700
        key down
        sleep 400
        key lsk
        sleep 700
        key down
        sleep 400
        key lsk
        sleep 900
'''

FLOWS.update({
    # Polski as the writing language (from the writing options): every multi-tap key through
    # its list and round again (abc)
    'text-pl-multitap-keys': flow(
        POLSKI + 'key hash 1500\nsleep 800\nkey hash\nsleep 800\n' +
        ''.join(presses(k, n, gap=200) + 'sleep 1500\nkey rsk 2500\nsleep 800\n'
                for k, n in [('1', 16), ('2', 11), ('3', 12), ('4', 7), ('5', 9), ('6', 11),
                             ('7', 11), ('8', 10), ('9', 11)])),
})


CREATE = '''
        sleep 20000
        key lsk
        sleep 600
        key ok             # Messages
        sleep 900
        key ok             # 1 Create message
        sleep 900
'''

FLOWS.update({
    # the multi-field editor: Messages > Create message, a To field and the message body
    'text-fields': flow('''
        shot create
        sleep 600
        shot create-blink
        key 5
        sleep 400
        shot to-5
        key 5
        sleep 100
        key 5
        sleep 100
        key 0
        sleep 100
        key 0
        sleep 100
        key 0
        sleep 100
        key 3
        sleep 400
        shot to-number
        key rsk
        sleep 400
        shot to-clear
        key down
        sleep 600
        shot body
        key 4
        sleep 100
        key 6
        sleep 100
        key 6
        sleep 100
        key 3
        sleep 600
        shot body-good
        key 0
        sleep 1200
        shot body-space
        key up
        sleep 600
        shot up-to
        key star
        sleep 600
        shot to-star
        key hash
        sleep 600
        shot to-hash
        key down
        sleep 600
        shot down-body
        frames start bodyclear
        key rsk 2500
        sleep 800
        frames stop
        shot body-cleared
        key up
        sleep 600
        key rsk 2500
        sleep 800
        shot to-cleared
        key rsk
        sleep 800
        shot to-back
    ''', pre=CREATE),
})


FLOWS.update({
    # T9 finds no word: Spell, the Add word popup (multi-tap), Add; the word is then T9's
    'text-spell': flow('''
        key 4
        key 6
        key 6
        key 3
        key 9
        key 9
        sleep 600
        shot rejected
        key lsk
        sleep 800
        shot add-word
        key 4
        sleep 100
        key 6
        sleep 100
        key 6
        sleep 100
        key 6
        sleep 900
        key 6
        sleep 100
        key 6
        sleep 100
        key 6
        sleep 100
        key 3
        sleep 100
        key 3
        sleep 100
        key 9
        sleep 100
        key 9
        sleep 100
        key 9
        sleep 900
        shot typed
        key lsk
        sleep 900
        shot added
        key 0
        sleep 900
        key 4
        key 6
        key 6
        key 3
        key 9
        key 9
        sleep 600
        shot again
        key down
        sleep 400
        shot again-next
        key down
        sleep 400
        shot again-next2
    '''),
})


FLOWS.update({
    # the editor's key tones (1G): multi-tap and T9 digits, # and its long press, Clear and its
    # repeat, the arrows, * and the picker's keys, OK
    'text-keytones': flow('''
        record start keys
        key 4
        sleep 400
        key 4
        sleep 1200
        key hash
        sleep 700
        key hash 1500
        sleep 900
        key 2
        sleep 400
        key 3
        sleep 1200
        key 5 1500
        sleep 900
        key left
        sleep 500
        key right
        sleep 500
        key up
        sleep 500
        key rsk
        sleep 600
        key rsk 1500
        sleep 900
        key star
        sleep 700
        key down
        sleep 500
        key 3
        sleep 500
        key ok
        sleep 900
        record stop
        key hash
        sleep 400
        key hash
        sleep 400
        key hash
        sleep 400
    ''' + word('12345678901234567890') + '''
        sleep 3000         # the typed digits' tones (1G queues them when keys come fast) done
        record start repeat
        key rsk 3000
        sleep 900
        record stop
    '''),
})


def keys(seq, gap=60, shots=None):
    """keys pressed in turn, `gap` ms apart; shots after the ones named (index: name)"""
    out = []
    for i, k in enumerate(seq.split()):
        out.append('key %s' % k)
        out.append('sleep %d' % gap)
        if shots and i in shots:
            out.append('shot %s' % shots[i])
    return '\n'.join(out) + '\n'


FLOWS.update({
    # T9 in English: words as they are typed (stems on the way), the alternatives (down, up,
    # wrapping), key 1's punctuation and words with an apostrophe, a sentence's capital, a held
    # digit inside a word, Clear within a word and on a word already typed
    'text-t9-en': flow(
        'frames start typing\n' +
        keys('4 6 6 3', 200, {0: 'g1', 1: 'g2', 2: 'g3', 3: 'good'}) +
        keys('down', 300, {0: 'alt1'}) + keys('down', 300, {0: 'alt2'}) + keys('down down down down', 300, {3: 'alt6'}) +
        keys('down down down down down down', 300, {5: 'wrapped'}) + keys('up', 300, {0: 'up'}) +
        'frames stop\n' +
        keys('0', 1200, {0: 'space'}) +
        keys('8 4 3', 200, {2: 'the'}) + keys('1', 400, {0: 'the-dot'}) + keys('down down', 400, {1: 'the-qmark'}) +
        keys('0', 1200) + keys('3 6 6 1 8', 200, {3: 'don-dot', 4: 'dont'}) +
        keys('0', 1200, {0: 'capital-next'}) + keys('2 2 2', 200, {2: 'stem3'}) + keys('2 2', 200, {1: 'stem5'}) +
        keys('rsk', 400, {0: 'clear1'}) + keys('rsk', 400, {0: 'clear2'}) +
        keys('0', 1200) + keys('rsk', 400, {0: 'clear-space'}) + keys('rsk', 400, {0: 'clear-letter'}) +
        keys('0', 1200) + keys('4', 200) + 'key 6 1500\nsleep 600\nshot held6\n' +
        keys('6 3', 200, {1: 'after-held'})),

    # T9 in Polish (the writing language from the writing options): words with their letters,
    # the alternatives, punctuation
    'text-t9-pl': flow(
        POLSKI +
        keys('2 9 2', 200, {2: 'byc'}) + keys('down', 300, {0: 'byc-alt'}) + keys('0', 1200) +
        keys('7 4 3', 200, {2: 'sie'}) + keys('down down', 300, {1: 'sie-alt'}) + keys('0', 1200) +
        keys('3 9 4 3 6', 200, {4: 'dzien'}) + keys('down', 300, {0: 'dzien-alt'}) + keys('1', 400, {0: 'dot'}) +
        keys('0', 1200) + keys('5 6 2 6 7 6 6', 200, {6: 'long'}) + keys('down down down', 300, {2: 'long-alt'}) +
        keys('0', 1200, {0: 'after'})),
})
