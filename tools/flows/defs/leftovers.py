"""Wave 3C: what the app agents left unbuilt in Messages and the Mobile tracker:
the voice server's editor, Broadcast's My channels and Language, SOS messages,
delivery reports, Recent recipients, Namecard, templates in a message, long messages; the
tracker's Recipients and Sender.

Every flow boots (the idle screen at 15.24 s) and keeps the panel lit with `key end` on the idle
screen where it waits.
"""

IDLE = '''
        sleep 20000
        key end
'''

MENU = '''
        key lsk
        sleep 600
        key ok             # Messages
        sleep 900
'''

SETTINGS = MENU + '''
        key 7
        sleep 900
'''

# Messages > Settings > Voicemail number > Voice server number
VS_LIST = SETTINGS + '''
        key 3
        sleep 900
        key 2
        sleep 900
'''


def flow(steps, pre=IDLE, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def shots(seq, gap=500):
    """`key K`, `sleep gap`, `shot NAME` for each K:NAME of a space-separated list"""
    out = ''
    for kn in seq.split():
        k, n = kn.split(':')
        out += '        key %s\n        sleep %d\n        shot %s\n' % (k, gap, n)
    return out


def tap(key, n, gap=200, wait=1000):
    """a multi-tap letter: `key` pressed n times `gap` ms apart, then `wait` for it to commit"""
    out = ''
    for i in range(n):
        out += '        key %s 60\n        sleep %d\n' % (key, gap if i < n - 1 else wait)
    return out


def digits(s, gap=200):
    return ''.join('        key %s\n        sleep %d\n' % ({'*': 'star', '#': 'hash'}.get(c, c), gap) for c in s)


FLOWS = {
    # The voice server's editor from Voice server number's Options > Edit: the empty editor (its
    # title scrolling), a name typed, the number, the options of each field, Save with no number
    # ("No number", then the number focused), a number typed and cleared, Save (no popup: the
    # list with the name), Edit again with both filled, Exit
    'msg-voiceserver': flow(VS_LIST + '''
        shot list
        key lsk
        sleep 600
        shot opts
        frames all edit
        key 1
        sleep 900
        frames stop
        shot editor
        sleep 1500
        shot marquee
        frames all type
''' + tap(2, 2) + tap(6, 3) + tap(9, 2, wait=1500) + '''
        frames stop
        shot name
        frames all down
        key down
        sleep 800
        frames stop
        shot number
        key lsk
        sleep 600
        shot num-opts
        key rsk
        sleep 600
        shot num-opts-back
        key up
        sleep 800
        shot up
        key lsk
        sleep 600
        shot name-opts
        frames all nonum
        key 1
        sleep 2600
        frames stop
        shot nonumber
        frames all digits
''' + digits('5550003') + '''
        frames stop
        shot digits
        key rsk
        sleep 600
        shot cleared
        key 3
        sleep 600
        frames all save
        key lsk
        sleep 600
        shot save-opts
        key 1
        sleep 1500
        frames stop
        shot saved
        key lsk
        sleep 600
        shot list-opts
        frames all reopen
        key 1
        sleep 900
        frames stop
        shot reopened
        key down
        sleep 600
        shot reopened-num
        key lsk
        sleep 600
        frames all exit
        key 3
        sleep 900
        frames stop
        shot exit
        key rsk
        sleep 800
        shot back
    '''),

    # Cancel with a change asks "Save?": No leaves; Yes with no number is "No number"; OK saves
    # a number alone ("No name"); Delete ("Deleted", then the Voicemail number list); Connect to
    # voice server with none set
    'msg-voiceserver-ask': flow(VS_LIST + '''
        key lsk
        sleep 600
        key 1
        sleep 900
''' + tap(8, 1) + '''
        key down
        sleep 600
        record start ask
        frames all ask
        key rsk
        sleep 600
        frames stop
        shot ask
        frames all no
        key rsk
        sleep 900
        frames stop
        record stop
        shot no
        key lsk
        sleep 600
        key 1
        sleep 900
''' + tap(8, 1) + '''
        key down
        sleep 600
        key rsk
        sleep 600
        record start nonumber
        frames all yes
        key lsk
        sleep 2600
        frames stop
        record stop
        shot yes-nonumber
''' + digits('55') + '''
        key up
        sleep 600
''' + shots('rsk:name-clear', 800) + '''
        key down
        sleep 600
        frames all ok
        key ok
        sleep 1500
        frames stop
        shot ok-saved
        key lsk
        sleep 600
        record start delete
        frames all delete
        key 2
        sleep 2500
        frames stop
        shot deleted
        frames all connect
        key 1
        sleep 2600
        frames stop
        record stop
        shot connect
        key rsk
        sleep 800
        shot connect-cancel
    '''),

    # The idle screen's 1 held with no voice server: "Voice server not entered", the editor
    # (Connect's), a number typed; OK saves it and calls it (the call screen shows the voice
    # server's name with its icon, which the web's call screens do not draw yet: no shots in the
    # call); 1 held again calls at once
    'msg-voiceserver-idle': flow('''
        frames all popup
        down 1
        sleep 1500
        up 1
        sleep 2600
        frames stop
        shot editor
        key down
        sleep 600
''' + digits('5550009') + '''
        shot typed
        frames all ok
        key ok
        sleep 400
        frames stop
        shot ok
        sleep 3000
        key end
        sleep 3000
        shot ended
        key end
        sleep 600
        frames all again
        down 1
        sleep 1500
        up 1
        sleep 300
        frames stop
        sleep 3000
        key end
        sleep 3000
        shot ended2
        key end
        sleep 600
        key lsk
        sleep 600
        key ok
        sleep 900
        key 7
        sleep 900
        key 3
        sleep 900
        key 2
        sleep 900
        shot list
    '''),
}


# Messages > Settings > Broadcast messages with Activation On and My channels chosen, My channels
# focused
BCAST_MY = SETTINGS + '''
        key 2
        sleep 900
        key right
        sleep 600
        key down
        sleep 600
        key ok
        sleep 600
        key lsk
        sleep 900
        key down
        sleep 600
'''

FLOWS.update({
    # Broadcast messages' My channels: the empty list, its options, Add channel's form (Code and
    # Title), "Enter code", a channel saved, the same code again, a second channel, ticking, Edit,
    # Delete channel, the form's My channels value, Save and the form again
    'msg-bcast-channels': flow(BCAST_MY + '''
        shot my
        frames all open
        key ok
        sleep 900
        frames stop
        shot list-empty
        key lsk
        sleep 700
        shot opts-empty
        frames all add
        key 4
        sleep 900
        frames stop
        shot add
        record start nocode
        frames all nocode
        key lsk
        sleep 2600
        frames stop
        record stop
        shot nocode
''' + digits('50') + '''
        shot code
        frames all title
        key down
        sleep 800
        frames stop
        shot title
        key lsk
        sleep 700
        shot title-opts
        key rsk
        sleep 700
''' + tap(2, 1) + '''
        shot title-a
        key up
        sleep 700
        shot code-again
        record start save
        frames all save
        key lsk
        sleep 2600
        frames stop
        record stop
        shot saved
        key lsk
        sleep 700
        shot opts
        key 4
        sleep 900
''' + digits('50') + '''
        record start exists
        frames all exists
        key lsk
        sleep 2600
        frames stop
        record stop
        shot exists
        key rsk
        sleep 400
        key rsk
        sleep 400
''' + digits('77') + '''
        key lsk
        sleep 2600
        shot saved2
        frames all untick
        key ok
        sleep 600
        frames stop
        shot untick
        frames all back
        key rsk
        sleep 900
        frames stop
        shot back-form
        key ok
        sleep 900
        shot relist
        key ok
        sleep 600
        key lsk
        sleep 700
        frames all listsave
        key 1
        sleep 2600
        frames stop
        shot list-saved
        key ok
        sleep 900
        shot list-again
        key up
        sleep 600
        key lsk
        sleep 700
        frames all edit
        key 3
        sleep 900
        frames stop
        shot edit
        key rsk
        sleep 600
        key rsk
        sleep 600
        shot edit-cleared
        key rsk
        sleep 900
        shot edit-back
        key rsk
        sleep 900
        shot edit-no
        key lsk
        sleep 700
        frames all delete
        key 2
        sleep 900
        frames stop
        shot delete-ask
        record start deleted
        frames all deleted
        key lsk
        sleep 2600
        frames stop
        record stop
        shot deleted
        key rsk
        sleep 900
        shot form
        frames all formsave
        key lsk
        sleep 1500
        frames stop
        shot form-saved
        key 2
        sleep 900
        key down
        sleep 500
        key down
        sleep 500
        shot reopened
    '''),

    # Broadcast messages' Language: the checklist of 17 (All and 16 languages, every one ticked),
    # All unticked and ticked again, a language unticked, OK: "16 languages" in the form
    'msg-bcast-language': flow(BCAST_MY + '''
        key down
        sleep 600
        shot lang
        frames all open
        key ok
        sleep 900
        frames stop
        shot list
        key ok
        sleep 600
        shot all-off
        key down
        sleep 500
        shot all-off-d
        key up
        sleep 500
        key ok
        sleep 600
        shot all-on
        key down
        sleep 500
        key ok
        sleep 600
        shot deutsch-off
        key up
        sleep 500
        shot all-row
        key up
        sleep 500
        shot wrap
        key ok
        sleep 600
        shot cesky-off
        frames all ok
        key lsk
        sleep 900
        frames stop
        shot ok
        key ok
        sleep 900
        shot reopen
        key rsk
        sleep 900
        shot back
        key lsk
        sleep 1500
        shot saved
        key 2
        sleep 900
        key down
        sleep 500
        key down
        sleep 500
        key down
        sleep 500
        shot again
    '''),
})

FLOWS.update({
    # My channels: a code longer than the box takes, a title over the line, Edit's Save, a
    # channel unticked and the list saved (the form's value with none ticked)
    'msg-bcast-edit': flow(BCAST_MY + '''
        key ok
        sleep 900
        key lsk
        sleep 700
        key 4
        sleep 900
''' + digits('1234567') + '''
        shot code-long
        key down
        sleep 700
''' + tap(8, 1, wait=200) + tap(2, 1, wait=200) + tap(2, 3, wait=200) + tap(4, 2, wait=200) + tap(4, 3, wait=200)
    + tap(5, 3, wait=200) + tap(6, 3, wait=200) + tap(6, 1, wait=200) + tap(6, 2, wait=200) + tap(7, 1, wait=200)
    + tap(7, 3, wait=200) + tap(8, 1, wait=200) + tap(8, 2, wait=200) + tap(9, 1, wait=200) + tap(9, 3, wait=200)
    + tap(2, 1, wait=1000) + '''
        shot title-full
        key up
        sleep 700
        shot code-up
        key lsk
        sleep 2600
        shot saved
        key lsk
        sleep 700
        frames all edit
        key 3
        sleep 900
        frames stop
        shot edit
        key rsk
        sleep 600
        record start editsave
        frames all editsave
        key lsk
        sleep 2600
        frames stop
        record stop
        shot edit-saved
        key ok
        sleep 600
        key lsk
        sleep 700
        key 1
        sleep 900
        shot none-ticked
        key ok
        sleep 900
        shot relist
        key rsk
        sleep 900
        key lsk
        sleep 1500
        key 2
        sleep 900
        key down
        sleep 500
        key down
        sleep 500
        key down
        sleep 500
        shot reopened
    '''),
})

# a text of 193 GSM characters (two parts of a concatenated message) and one of 113 Polish
# characters (UCS2, two parts)
LONG = ('The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs. '
        'How vexingly quick daft zebras jump! Sphinx of black quartz, judge my vow. '
        'The five boxing wizards jump quickly at dawn.')
LONG_PL = ('Zażółć gęślą jaźń, pchnąć w tę łódź jeża lub ośm skrzyń fig. Mężny bądź, chroń pułk twój '
           'i sześć flag. Żółw łódź.')

# The long messages need e1200-hle's test network to send concatenated SMS (texts over one
# message go as parts with the 23.040 concatenation header).
FLOWS.update({
    # a long message arriving (two parts, one message): the envelope and the card after the last
    # part, View, the viewer scrolled to its end, the Messages list's count, the Inbox's row,
    # Delete ("Deleted" with the SIM's count of records)
    'msg-long-receive': flow('''
        frames all arrive
        sms 5550003 ''' + LONG + '''
        sleep 6000
        frames stop
        shot card
        frames all view
        key lsk
        sleep 900
        frames stop
        shot view
''' + shots('down:d1 down:d2 down:d3 down:d4 down:d5 down:d6 down:d7 down:d8 down:d9 down:d10 up:u1', 500) + '''
        key rsk
        sleep 800
        key lsk
        sleep 600
        key ok
        sleep 900
        shot messages
        key 2
        sleep 900
        shot inbox
        key lsk
        sleep 700
        frames all delete
        key 4
        sleep 2000
        frames stop
        shot deleting
        sleep 2500
        shot deleted
    '''),

    # a long Polish message (UCS2, two parts): the card, the viewer, the Inbox's row
    'msg-long-receive-pl': flow('''
        frames all arrive
        sms 5550004 ''' + LONG_PL + '''
        sleep 6000
        frames stop
        shot card
        key lsk
        sleep 900
        shot view
''' + shots('down:d1 down:d2 down:d3 down:d4 down:d5 down:d6', 500) + '''
        key rsk
        sleep 800
        key lsk
        sleep 600
        key ok
        sleep 900
        key 2
        sleep 900
        shot inbox
    '''),
})

# Messages > Settings > Text messages > Sending options with Delivery report ticked and saved,
# then Create message to 5550003 with "Hi" (T9 4 4) on the body
REPORT_ON = SETTINGS + '''
        key 1
        sleep 900
        key 1
        sleep 900
        key down
        sleep 500
        key down
        sleep 500
        key down
        sleep 500
        key down
        sleep 500
        key ok
        sleep 500
        key lsk
        sleep 1500
        key end
        sleep 600
        key left
        sleep 900
''' + digits('5550003') + '''
        key down
        sleep 600
        key 4
        key 4
        sleep 800
'''

# Delivery reports need e1200-hle's test network to answer a message sent with TP-SRR with an
# SMS-STATUS-REPORT (5 s after the message's RP-ACK, `report status N` for another TP-ST).
FLOWS.update({
    # a message sent with Delivery report on: "Message sent", the report arriving (the envelope
    # and the card), View: the report's page, scrolled; the Inbox's row and its options; View
    # from the options, Delete from the report's page
    'msg-report': flow(REPORT_ON + '''
        frames all send
        key ok
        sleep 3000
        frames stop
        shot sent
        frames all arrive
        sleep 7000
        frames stop
        shot card
        frames all view
        key lsk
        sleep 900
        frames stop
        shot report
        key down
        sleep 600
        shot down
        key down
        sleep 600
        shot down2
        key up
        sleep 600
        shot up
        key rsk
        sleep 900
        shot back
        key lsk
        sleep 600
        key ok
        sleep 900
        shot messages
        key 2
        sleep 900
        shot inbox
        key lsk
        sleep 700
        shot opts
        key 1
        sleep 900
        shot opts-view
        frames all delete
        key lsk
        sleep 900
        shot view-lsk
        sleep 2500
        frames stop
        shot deleted
        key rsk
        sleep 900
        shot after
    '''),

    # a report left unread (the card's Exit): its row in the Inbox, OK opens it, Back to the
    # Inbox (the row read), Delete from the Inbox's options
    'msg-report-row': flow(REPORT_ON + '''
        key ok
        sleep 10000
        key rsk
        sleep 900
        key lsk
        sleep 600
        key ok
        sleep 900
        key 2
        sleep 900
        shot inbox
        frames all open
        key ok
        sleep 900
        frames stop
        shot report
        frames all back
        key rsk
        sleep 900
        frames stop
        shot back
        key lsk
        sleep 700
        frames all delete
        key 2
        sleep 3000
        frames stop
        shot deleted
    '''),

    # a report saying the message was not delivered (TP-ST 0x41, "Failed")
    'msg-report-failed': flow('''
        report status 65
''' + REPORT_ON + '''
        key ok
        sleep 10000
        shot card
        key lsk
        sleep 900
        shot report
    '''),
})


def t9words(n, word='4663'):
    """n words typed in T9 ("good" by default) each followed by a space (0)"""
    out = ''
    for i in range(n):
        for d in word:
            out += '        key %s\n        sleep 60\n' % d
        out += '        key 0\n        sleep 60\n'
    return out


# Create message from the idle screen's left key, To 5550003, the body focused
TO_BODY = '''
        key left
        sleep 900
''' + digits('5550003') + '''
        key down
        sleep 600
'''

FLOWS.update({
    # a message longer than one part: the body's lines and scrolling, the counter passing 160
    # ("753 2/6"), sending it (two parts on the network), "Message sent", the Sentbox's copy
    # (e1200-hle main sends any length; the network's log names the parts)
    'msg-long-send': flow(TO_BODY + t9words(10) + '''
        sleep 600
        shot fifty
''' + t9words(21) + '''
        sleep 600
        shot one-fifty-five
''' + t9words(1) + '''
        sleep 600
        shot one-sixty
''' + t9words(1) + '''
        sleep 600
        shot one-sixty-five
        frames all send
        key ok
        sleep 2000
        shot sending
        sleep 2000
        shot sending2
        sleep 6000
        frames stop
        shot sent
        light 12000 10
        key lsk
        sleep 600
        key ok
        sleep 900
        key 3
        sleep 900
        shot sentbox
        key ok
        sleep 900
        shot view
        key down
        sleep 500
        key down
        sleep 500
        key down
        sleep 500
        shot view-down
    '''),
})

FLOWS.update({
    # the body growing word by word: three lines under To, four and five in a box from row 17 (To
    # scrolled away), then the text scrolling a line at a time; the scroll bar's thumb by pixels
    'msg-long-body': flow(TO_BODY + ''.join(t9words(1) + '        sleep 900\n        shot w%02d\n' % (i + 1) for i in range(20)) + '''
        key up
        sleep 500
        shot up1
    '''),
})

# a template "Hi" (Messages > Templates > Create, T9 4 4, Options > Save)
TEMPLATE = MENU + '''
        key 6
        sleep 900
        key lsk
        sleep 900
        key 4
        key 4
        sleep 900
        key lsk
        sleep 800
        key 1
        sleep 3000
        key end
        sleep 600
'''

FLOWS.update({
    # Add text in the message editor: Template (the list, an empty slot, the template inserted at
    # the cursor), Namecard (with a contact on the SIM)
    'msg-addtext': flow(TEMPLATE + TO_BODY + '''
        key 6
        key 6
        sleep 900
        key 0
        sleep 1200
        shot typed
        key lsk
        sleep 800
        key 3
        sleep 800
        shot addtext
        frames all template
        key 1
        sleep 900
        frames stop
        shot templates
        key down
        sleep 600
        frames all empty
        key lsk
        sleep 2500
        frames stop
        shot empty-slot
        key up
        sleep 600
        frames all insert
        key lsk
        sleep 900
        frames stop
        shot inserted
        key lsk
        sleep 800
        key 3
        sleep 800
        frames all namecard
        key 2
        sleep 1500
        frames stop
        shot namecard
        frames all nameok
        key ok
        sleep 1500
        frames stop
        shot namecard-ok
        sleep 2000
        shot namecard-later
    ''', adn=[('Anna', '5550011'), ('Bob', '5550012')]),

    # Block number's Add > Recent recipients, after a message sent to 5550003
    'msg-recent': flow(TO_BODY + '''
        key 4
        key 4
        sleep 900
        key ok
        sleep 4000
        key end
        sleep 600
''' + SETTINGS + '''
        key 1
        sleep 900
        key 2
        sleep 900
        key lsk
        sleep 800
        key 2
        sleep 800
        shot add
        frames all recent
        key 2
        sleep 1500
        frames stop
        shot recent
        frames all pick
        key ok
        sleep 1500
        frames stop
        shot picked
        key lsk
        sleep 800
        shot opts
        frames all add
        key 1
        sleep 2500
        frames stop
        shot added
        sleep 1500
        shot added-later
        key lsk
        sleep 800
        key 2
        sleep 800
        key 2
        sleep 1500
        key lsk
        sleep 800
        frames all delete
        key 2
        sleep 2500
        frames stop
        shot nothing
        key ok
        sleep 600
        key lsk
        sleep 800
        frames all delete2
        key 2
        sleep 900
        frames stop
        shot delete-all
        frames all yes
        key lsk
        sleep 2500
        frames stop
        shot deleted
        sleep 1500
        shot deleted-later
    '''),
})

# a number typed, the cursor moved two digits left, a digit put in there, the cursor moved
# right, Clear: each a shot 100 ms after the key (mmi/screens/numentry.ts)
CURSOR = ''.join('        key %s 60\n        sleep 90\n' % d for d in '5550011') + '        shot typed\n' + ''.join(
    '        key %s 60\n        sleep 40\n        shot %s\n' % (k, n)
    for n, k in (('l1', 'left'), ('l2', 'left'), ('ins', '9'), ('r1', 'right'), ('clr', 'rsk')))

FLOWS.update({
    # the cursor moving in a number: a channel's Code (three digits), the voice server's number
    'msg-bcast-cursor': flow(BCAST_MY + '''
        key ok
        sleep 900
        key lsk
        sleep 700
        key 4
        sleep 900
        key 1 60
        sleep 140
        key 2 60
        sleep 140
        shot code
        key left 60
        sleep 40
        shot l1
        key 5 60
        sleep 40
        shot ins
        key left 60
        sleep 40
        shot l2
        key left 60
        sleep 40
        shot l3
        key right 60
        sleep 40
        shot r1
        key rsk 60
        sleep 40
        shot clr
        key right 60
        sleep 40
        shot r2
        key right 60
        sleep 40
        shot r3
'''),
    'msg-voiceserver-cursor': flow(VS_LIST + '''
        key lsk
        sleep 600
        key 1
        sleep 900
        key down
        sleep 800
''' + CURSOR),
})
