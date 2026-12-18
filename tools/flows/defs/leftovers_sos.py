"""Wave 3C: the Mobile tracker's Recipients editor and Sender (Settings > Security > Mobile
tracker) and SOS messages (Messages > Settings > SOS messages: the recipients, the
notifications, sending with the Call key pressed four times while the keypad is locked).

Every flow starts from a fresh phone.
"""


def keys(seq, gap=600):
    """`key K` then `sleep gap` for each key of a space-separated list"""
    return ''.join('        key %s\n        sleep %d\n' % (k, gap) for k in seq.split())


def typ(digits, gap=300):
    return keys(' '.join({'*': 'star', '#': 'hash'}.get(c, c) for c in digits), gap)


def fk(name, k, mid=600, rest=0, shot=None):
    """`frames all NAME` round key `k`: a shot `mid` ms after it, then `rest` ms more"""
    return ('        frames all %s\n        key %s\n        sleep %d\n        shot %s\n' % (name, k, mid, shot or name)
            + ('        sleep %d\n' % rest if rest else '') + '        frames stop\n')


def shot(name):
    return '        shot %s\n' % name


def sleep(ms):
    return '        sleep %d\n' % ms


def plus():
    """`0` held: "+" (in a number box)"""
    return '        down 0\n        sleep 1200\n        up 0\n        sleep 600\n'


SETTINGS = '        sleep 20000\n        key lsk\n        sleep 500\n        key 9\n        sleep 600\n'
# Security > Mobile tracker: a new phone password (1234 twice), then the form
TRACKER = SETTINGS + keys('5 7', 600) + typ('1234') + keys('ok') + typ('1234') + keys('ok', 3500)

FLOWS = {
    # The tracker's Recipients editor: two "To" rows; its options on an empty row and on a filled
    # one; Contacts with none ("Entry is empty"); Recent recipients ("Empty"); Exit; a number
    # with "+" (0 held) saved by OK; one without: "Enter country code?" (Yes back to it, No saves);
    # the form's value; Save
    'settings-security-tracker-recipients': {'steps': TRACKER + keys('right down') + fk('open', 'ok', 900)
                                             + fk('opts-empty', 'lsk', 700) + '        record start empty\n'
                                             + fk('contacts', '1', 600, 2000) + '        record stop\n'
                                             + shot('contacts-gone') + keys('lsk', 700) + fk('recent', '2', 900)
                                             + fk('recent-back', 'rsk', 900) + plus() + typ('48') + shot('plus')
                                             + fk('down', 'down') + fk('up', 'up') + fk('opts-filled', 'lsk', 700)
                                             + fk('exit', '4', 900) + fk('reopen', 'ok', 900) + plus() + typ('48')
                                             + keys('down') + typ('555') + shot('second') + '        record start ask\n' + fk('ask', 'ok', 900)
                                             + '        record stop\n'
                                             + fk('yes', 'lsk', 900) + fk('ask2', 'ok', 900) + fk('no', 'rsk', 1500)
                                             + fk('reopen2', 'ok', 900) + fk('clear', 'rsk', 900)
                                             + keys('lsk', 700) + fk('exit2', '4', 900)
                                             + fk('warning', 'lsk', 900) + fk('reject', 'rsk', 900)
                                             + keys('right') + fk('warning2', 'lsk', 900) + fk('scroll', 'down', 600)
                                             + keys('down down down down down down down down down down', 300)
                                             + shot('scroll-end') + '        record start accept\n' + fk('accept', 'lsk', 600, 2000)
                                             + '        record stop\n' + shot('saved-gone')
                                             + fk('again', '7', 1000) + typ('1234') + fk('again-ok', 'ok', 1000)
                                             + keys('down down') + shot('again-sender')},

    # The tracker's Sender: a text field (the editor's title bar "15 Mobile tracker", Abc), a
    # letter, its options (Save, Writing options, Exit), Clear, the Message ("Keep this message",
    # fixed: OK saves), Save with On and no recipient
    'settings-security-tracker-sender': {'steps': TRACKER + keys('right down') + fk('sender', 'down', 800)
                                         + sleep(1500) + shot('marquee') + fk('typed', '2', 1000) + keys('3 3', 200)
                                         + sleep(1000) + shot('typed2') + fk('opts', 'lsk', 700) + fk('opts-back', 'rsk', 700)
                                         + fk('clear', 'rsk', 700) + fk('message', 'down', 800) + fk('up', 'up', 800)
                                         + keys('down') + fk('ok', 'ok', 600, 2000) + shot('ok-gone')},
}


# Messages > Settings > SOS messages > Sending options, Sending SOS On, Recipients focused
SOS = '''        sleep 20000
        key end
        key lsk
        sleep 600
        key ok
        sleep 900
        key 7
        sleep 900
        key 4
        sleep 900
        key 1
        sleep 900
''' + keys('right down')
# +48 typed in the SOS recipients and saved there, the form's Save and "Send notifications to new
# recipients?"
SOS_SET = SOS + keys('ok', 900) + plus() + typ('48') + keys('lsk', 700) + keys('1', 1500)

FLOWS.update({
    # SOS's Recipients editor: five "To" rows (wrapping), its options (OK and Options alike) on an
    # empty and a filled row, Contact list with no contacts, Recent recipients, Exit, a number
    # saved into the form, Cancel on the form with a change ("Save?", No)
    'msg-sos-recipients': {'steps': SOS + fk('open', 'ok', 900) + fk('opts-empty', 'lsk', 700)
                           + fk('contacts', '1', 600, 2000) + shot('contacts-gone') + keys('lsk', 700)
                           + fk('recent', '2', 900) + fk('recent-back', 'rsk', 900)
                           + keys('down down down down', 400) + shot('down4') + fk('wrap', 'down') + fk('up', 'up')
                           + keys('down') + plus() + typ('48') + shot('plus') + fk('ok', 'ok', 700)
                           + fk('exit', '4', 900) + fk('reopen', 'ok', 900) + plus() + typ('48') + keys('down')
                           + typ('555') + keys('lsk', 700) + fk('save', '1', 1500) + keys('down down')
                           + shot('message') + fk('cancel', 'rsk', 700) + fk('no', 'rsk', 900)},

    # Save with a new recipient: "Send notifications to new recipients?"; Yes sends "You are
    # registered as an SOS message recipient." (the sending screen, "Message sent"), then the SOS
    # list; the status bar's SOS icon on the idle screen; the Sentbox
    'msg-sos-notify': {'steps': SOS_SET + fk('ask', 'lsk', 900) + fk('yes', 'lsk', 6000) + shot('list')
                       + keys('end', 1000) + shot('idle') + keys('lsk ok', 900) + keys('3', 900) + shot('sentbox')
                       + keys('end', 1000) + keys('lsk ok 7 4 1', 900) + shot('form')},

    # No: "Send SOS messages deactivated" and the form with Sending SOS Off; Save
    'msg-sos-off': {'steps': SOS_SET + keys('lsk', 700) + fk('no', 'rsk', 600, 2500) + shot('form')
                    + fk('save', 'lsk', 1500) + keys('end', 1000) + shot('idle')},
})

FLOWS.update({
    # Sending SOS messages: SOS on with +48 (notified), the keypad locked; Call pressed four times:
    # the vibrator, "I am in an emergency. Please help me" to +48 (the network's log), the status
    # bar's SOS icon turning red, the panel going dark; a key: the idle screen without soft keys,
    # keys doing nothing; End: the ordinary lock again
    'msg-sos-send': {'steps': SOS_SET + keys('lsk', 700) + keys('lsk', 6000) + keys('end', 1000)
                     + '        down star\n        sleep 1500\n        up star\n        sleep 3000\n' + shot('locked')
                     + '        frames all sos\n' + keys('call call call call', 100) + 'light 3500 10\n        frames stop\n'
                     + shot('dark') + sleep(6000) + shot('dark2') + fk('wake', '5', 1000) + fk('lsk', 'lsk', 1000)
                     + fk('star', 'star', 1000) + fk('end', 'end', 1500) + fk('nag', 'lsk', 1000)
                     + 'light 14000 10\n' + shot('later') + fk('wake2', '5', 1000) + 'light 7000 10\n' + shot('later2')},
})

FLOWS.update({
    # An SOS message received: an SMS with the user data header the phone puts on its own SOS
    # messages (`smsudh`, a command of e1200-hle's test network).
    # Receiving options SOS (the default): the card and the SOS alert (sounds.js 'sos'); Normal:
    # the message tone
    'msg-sos-receive': {'steps': '''        sleep 20000
        key end
        record start sos
        frames all card
        smsudh 020482A682A7 +48555 I am in an emergency. Please help me
        sleep 4000
        frames stop
        shot card
        sleep 5000
        record stop
        key rsk
        sleep 800
        shot exit
''' + keys('lsk ok 7 4 2', 900) + fk('normal', 'lsk', 900) + keys('end', 1000) + '''
        record start normal
        smsudh 020482A682A7 +48555 I am in an emergency. Please help me
        sleep 4000
        shot card2
        sleep 5000
        record stop
    '''},
})
