"""Wave 2D: Messages (main menu 5).

Messages come from the test network (`sms NUMBER TEXT`, received as the firmware stores them:
on the SIM while it has room) and from the phone itself (sent copies, drafts, templates). Every
flow boots (the idle screen at 15.24 s) and keeps the panel lit with `key end` on the idle screen
where it waits.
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


def receive(*msgs, gap=3000):
    """messages from the test network while the idle screen shows, each card closed with Exit"""
    out = []
    for number, text in msgs:
        out += ['sms %s %s' % (number, text), 'sleep %d' % gap, 'key rsk', 'sleep 500']
    return '\n'.join(out) + '\n'


THREE = receive(('5550003', 'First'), ('5550004', 'Second'),
                ('5550005', 'The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs.'))


def flow(steps, pre=IDLE, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def keys(seq, gap=500):
    """`key K` then `sleep gap` for each key of a space-separated list"""
    return ''.join('        key %s\n        sleep %d\n' % (k, gap) for k in seq.split())


def shots(seq, gap=500):
    """`key K`, `sleep gap`, `shot NAME` for each K:NAME of a space-separated list"""
    out = ''
    for kn in seq.split():
        k, n = kn.split(':')
        out += '        key %s\n        sleep %d\n        shot %s\n' % (k, gap, n)
    return out


FLOWS = {
    # a message on the idle screen: the envelope, the "1 New message" card (View / Exit), View
    # opens the message; Back goes home; then two more: "2 New messages", View opens the Inbox
    'msg-receive': flow('''
        frames all card
        sms 5550003 Hello from the test network
        sleep 2500
        frames stop
        shot card
        sleep 1000
        shot card-later
        frames all view
        key lsk
        sleep 800
        frames stop
        shot viewer
        key rsk
        sleep 800
        shot back-idle
        sms 5550004 Second message
        sleep 2500
        shot card-again
        sms 5550005 Third
        sleep 2500
        shot card-two
        key lsk
        sleep 900
        shot inbox
        key rsk
        sleep 900
        shot inbox-back
        key end
        sleep 600
        shot idle
    '''),

    # the card's Exit and the envelope; a message while the main menu shows (the card over it)
    'msg-receive-exit': flow('''
        sms 5550003 Hello
        sleep 2500
        shot card
        frames all exit
        key rsk
        sleep 800
        frames stop
        shot exit
        key lsk
        sleep 800
        shot menu
        sms 5550004 Over the menu
        sleep 2500
        shot card-menu
        key rsk
        sleep 800
        shot exit-menu
        key end
        sleep 800
        shot idle
    '''),

    # three messages: the Messages list's counts, the Inbox (two-line rows, scrolling, wrap,
    # the tabs), the viewer (scrolling a long message, * and # to the other messages) and back
    'msg-inbox': flow(THREE + MENU + '''
        shot messages
        frames all inbox
        key 2
        sleep 900
        frames stop
        shot inbox
        key down
        sleep 400
        shot inbox-2
        key down
        sleep 400
        shot inbox-3
        key down
        sleep 400
        shot inbox-wrap
        key up
        sleep 400
        shot inbox-up
        key right
        sleep 400
        shot sentbox
        key right
        sleep 400
        shot outbox
        key right
        sleep 400
        shot drafts
        key right
        sleep 400
        shot inbox-again
        key left
        sleep 400
        shot drafts-left
        key right
        sleep 400
        frames all view
        key ok
        sleep 900
        frames stop
        shot view-long
        key down
        sleep 400
        shot view-down
        key down
        sleep 400
        key down
        sleep 400
        key down
        sleep 400
        shot view-down4
        key down
        sleep 400
        key down
        sleep 400
        shot view-end
        key up
        sleep 400
        shot view-up
        key hash
        sleep 800
        shot view-hash
        key hash
        sleep 800
        shot view-hash2
        key hash
        sleep 800
        shot view-hash3
        key star
        sleep 800
        shot view-star
        key rsk
        sleep 800
        shot back-inbox
        key rsk
        sleep 800
        shot back-messages
        key end
        sleep 800
        shot idle
    '''),

    # the options of the Inbox (ten rows, two submenus) and of the viewer
    'msg-inbox-opts': flow(THREE + MENU + '''
        key 2
        sleep 900
        frames all opts
        key lsk
        sleep 800
        frames stop
        shot opts
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot opts-5
        key down
        sleep 300
        shot opts-6
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot opts-9
        key down
        sleep 300
        shot opts-10
        key down
        sleep 300
        shot opts-wrap
        frames all sub
        key 5
        sleep 600
        frames stop
        shot sub-delete
        key down
        sleep 300
        shot sub-down
        key left
        sleep 400
        shot sub-left
        key right
        sleep 400
        shot sub-right
        key rsk
        sleep 400
        shot sub-back
        key 9
        sleep 600
        shot sub-listby
        key rsk
        sleep 400
        key rsk
        sleep 600
        shot closed
        key ok
        sleep 900
        key lsk
        sleep 800
        shot view-opts
        key up
        sleep 300
        shot view-opts-8
        key up
        sleep 300
        key up
        sleep 300
        key up
        sleep 300
        shot view-opts-5
        key rsk
        sleep 600
        shot view-closed
        key end
        sleep 800
        shot idle
    '''),
}


# three messages, the second with a number in its text (Cut address)
THREE2 = receive(('5550003', 'First'), ('5550004', 'Second 5551234 call me'), ('5550005', 'Third'))
INBOX = THREE2 + MENU + '''
        key 2
        sleep 900
'''

FLOWS.update({
    # Delete from the Inbox's options: "Deleting message...", "Deleted" with the memories'
    # counts, the list; then from the viewer's options
    'msg-delete': flow(INBOX + '''
        key lsk
        sleep 800
        frames all delete
        key 4
        sleep 300
        shot deleting
        sleep 1200
        shot deleted
        sleep 2500
        frames stop
        shot list
        key rsk
        sleep 800
        shot messages
        key 2
        sleep 900
        key ok
        sleep 900
        shot viewer
        key lsk
        sleep 800
        frames all vdelete
        key 3
        sleep 300
        shot vdeleting
        sleep 1200
        shot vdeleted
        sleep 2500
        frames stop
        shot vlist
        key end
        sleep 800
        shot idle
    '''),

    # Protection on: its popup, the options then; Delete asks first; off again from the viewer
    'msg-protect': flow(INBOX + '''
        key lsk
        sleep 800
        key up
        sleep 300
        shot opts-10
        frames all protect
        key ok
        sleep 300
        shot protecting
        sleep 2700
        frames stop
        shot protected
        key lsk
        sleep 800
        key up
        sleep 300
        shot opts-protected
        key rsk
        sleep 600
        key lsk
        sleep 800
        frames all delprot
        key 4
        sleep 800
        frames stop
        shot del-protected
        key rsk
        sleep 800
        shot del-no
        key ok
        sleep 900
        shot viewer
        key lsk
        sleep 800
        key up
        sleep 300
        shot vopts-protected
        key ok
        sleep 300
        shot unprotecting
        sleep 2700
        shot unprotected
        key lsk
        sleep 800
        key up
        sleep 300
        shot vopts-unprotected
        key end
        sleep 800
        shot idle
    '''),

    # Delete multiple: the checkbox list (ticks, Delete all, scrolling), Delete; then All
    'msg-multiple': flow(INBOX + '''
        key lsk
        sleep 800
        key 5
        sleep 600
        frames all multiple
        key 1
        sleep 1000
        frames stop
        shot multiple
        key lsk
        sleep 300
        shot nothing
        sleep 2500
        shot nothing-gone
        key ok
        sleep 400
        shot tick-all
        key ok
        sleep 400
        shot untick-all
        key down
        sleep 400
        shot down
        key ok
        sleep 400
        shot tick1
        key down
        sleep 400
        shot down2
        key down
        sleep 400
        shot down3
        key ok
        sleep 400
        shot tick3
        key down
        sleep 400
        shot wrap
        key up
        sleep 400
        shot up-wrap
        frames all deleting
        key lsk
        sleep 300
        shot deleting
        sleep 1200
        shot deleted
        sleep 2500
        frames stop
        shot after
        key lsk
        sleep 800
        key 5
        sleep 600
        key 2
        sleep 800
        shot all
        frames all all
        key lsk
        sleep 300
        shot all-deleting
        sleep 1200
        shot all-deleted
        sleep 2500
        frames stop
        shot all-after
        key rsk
        sleep 800
        shot messages
    '''),

    # Move to phone: "Moved", where it returns, the Inbox then (the phone's message), its options
    'msg-move': flow(INBOX + '''
        key down
        sleep 400
        key lsk
        sleep 800
        frames all move
        key 8
        sleep 300
        shot moving
        sleep 2700
        frames stop
        shot moved
        key 2
        sleep 900
        shot inbox
        key up
        sleep 400
        shot phone-row
        key lsk
        sleep 800
        shot opts
        key up
        sleep 300
        shot opts-10
        key up
        sleep 300
        key up
        sleep 300
        shot opts-8
        key rsk
        sleep 600
        key ok
        sleep 900
        shot viewer
        key lsk
        sleep 800
        shot vopts
        key up
        sleep 300
        shot vopts-last
        key rsk
        sleep 600
        key rsk
        sleep 800
        key rsk
        sleep 800
        shot messages
    '''),

    # List by: Read/Unread, Date, Sender, Type (one message read first)
    'msg-listby': flow(INBOX + '''
        key down
        sleep 400
        key ok
        sleep 900
        key rsk
        sleep 800
        shot read-one
        key lsk
        sleep 800
        key 9
        sleep 600
        key 1
        sleep 1500
        shot by-read
        key lsk
        sleep 800
        key 9
        sleep 600
        key 2
        sleep 1500
        shot by-date
        key lsk
        sleep 800
        key 9
        sleep 600
        key 3
        sleep 1500
        shot by-sender
        key lsk
        sleep 800
        key 9
        sleep 600
        key 4
        sleep 1500
        shot by-type
        key rsk
        sleep 800
        key 2
        sleep 900
        shot again
    '''),

    # Block by address
    'msg-block': flow(INBOX + '''
        key lsk
        sleep 800
        frames all block
        key 7
        sleep 300
        shot blocking
        sleep 2700
        frames stop
        shot blocked
        key rsk
        sleep 800
        key 7
        sleep 900
        key 1
        sleep 900
        key 2
        sleep 900
        shot block-list
    '''),

    # Cut address: the numbers in a message, their options
    'msg-cut': flow(INBOX + '''
        key down
        sleep 400
        key ok
        sleep 900
        key lsk
        sleep 800
        frames all cut
        key 5
        sleep 1000
        frames stop
        shot cut
        key down
        sleep 400
        shot cut-down
        key lsk
        sleep 800
        shot cut-opts
        key rsk
        sleep 600
        key rsk
        sleep 800
        shot back
    '''),

    # Add to Contacts: New or Update, the number's type
    'msg-addcontact': flow(INBOX + '''
        key lsk
        sleep 800
        key 6
        sleep 900
        shot type
        key down
        sleep 400
        key ok
        sleep 400
        shot update
        sleep 2500
        shot update-gone
        key up
        sleep 400
        key ok
        sleep 900
        shot numtype
        key down
        sleep 400
        shot numtype-down
        key rsk
        sleep 800
        shot back
        key rsk
        sleep 800
        shot back2
    '''),

    # Reply and Forward from the viewer's options; End leaves (asking when there is text)
    'msg-reply': flow(INBOX + '''
        key ok
        sleep 900
        key lsk
        sleep 800
        frames all reply
        key 1
        sleep 900
        frames stop
        shot reply
        key up
        sleep 600
        shot reply-to
        key end
        sleep 900
        shot reply-end
        key right
        sleep 900
        shot idle-right
        key 2
        sleep 900
        key ok
        sleep 900
        key lsk
        sleep 800
        frames all forward
        key 2
        sleep 900
        frames stop
        shot forward
        key down
        sleep 600
        shot forward-body
        key end
        sleep 900
        shot forward-end
        key rsk
        sleep 800
        shot forward-back
        key end
        sleep 900
        key down
        sleep 400
        shot forward-save
        key ok
        sleep 300
        shot saving
        sleep 2700
        shot saved
    '''),
})


# Messages > Create message, the To field focused
CREATE = MENU + '''
        key 1
        sleep 900
'''
NUMBER = '''
        key 5
        key 5
        key 5
        key 0
        key 0
        key 0
        key 3
        sleep 500
'''
# the body: "Hi" in T9 (4, 4)
HI = '''
        key down
        sleep 600
        key 4
        key 4
        sleep 800
'''

FLOWS.update({
    # sending: OK on the body, the sending screen (its turning arc), "Message sent", back to the
    # Messages list; the Sentbox, its options and the sent message
    'msg-send': flow(CREATE + NUMBER + HI + '''
        shot typed
        frames all send
        key ok
        sleep 300
        shot sending
        sleep 700
        shot sending-1000
        sleep 1000
        shot sent
        sleep 3000
        frames stop
        shot after
        key 3
        sleep 900
        shot sentbox
        key lsk
        sleep 800
        shot opts
        key up
        sleep 300
        shot opts-last
        key rsk
        sleep 600
        key ok
        sleep 900
        shot viewer
        key lsk
        sleep 800
        shot vopts
        key rsk
        sleep 600
        key rsk
        sleep 800
        key left
        sleep 400
        shot inbox-tab
        key rsk
        sleep 800
        shot messages
    '''),

    # no service: the sending screen, "Error" with Retry / Cancel; Cancel, then Retry
    'msg-send-fail': flow('''
        network off
        sleep 7000
        key end
        sleep 1000
        shot nonet
    ''' + CREATE + NUMBER + HI + '''
        frames all send
        key ok
        sleep 300
        shot sending
        sleep 700
        shot error
        sleep 3000
        frames stop
        shot error-later
        frames all cancel
        key rsk
        sleep 1500
        frames stop
        shot cancel
        key ok
        sleep 1500
        shot again
        frames all retry
        key lsk
        sleep 2000
        frames stop
        shot retry
        key end
        sleep 1000
        shot idle
        key lsk
        sleep 600
        key ok
        sleep 900
        shot messages
        key 4
        sleep 900
        shot outbox
    '''),

    # OK on an empty To and on the body with no recipient (Add recipients' popup, "Entry is
    # empty" with no contacts); the Options of both fields and their submenus
    'msg-editor-opts': flow(CREATE + '''
        frames all to-ok
        key ok
        sleep 800
        frames stop
        shot to-ok
        key lsk
        sleep 600
        shot empty
        sleep 2500
        shot empty-gone
    ''' + shots('lsk:to-opts 1:to-add rsk:to-add-back down:to-down up:to-up rsk:to-closed down:body', 600) + '''
        key ok
        sleep 800
        shot body-ok
        key rsk
        sleep 600
    ''' + shots('lsk:body-opts up:body-last up:body-5 3:addtext rsk:addtext-back 4:writing 1:methods rsk:methods-back', 600)),

    # the Recipient list (from To's options with a number typed), its options; Sending options
    'msg-recipients': flow(CREATE + NUMBER + '''
        key lsk
        sleep 800
        shot opts
        frames all rlist
        key 3
        sleep 900
        frames stop
        shot rlist
    ''' + shots('down:down 5:typed 5:typed2 down:down2 down:down3 down:down4 down:down5 down:scroll lsk:opts2', 500)
    + shots('rsk:opts2-back rsk:back lsk:opts3 5:sendopts rsk:sendopts-back', 900)),

    # End with text: Exit without saving; again, Save in Drafts; the Drafts box
    'msg-drafts': flow(CREATE + NUMBER + HI + '''
        frames all end
        key end
        sleep 800
        frames stop
        shot end
        key down
        sleep 300
        shot end-down
        key rsk
        sleep 600
        shot end-back
        key end
        sleep 800
        key ok
        sleep 1000
        shot nosave
    ''' + CREATE + NUMBER + HI + '''
        key end
        sleep 800
        key down
        sleep 300
        frames all save
        key ok
        sleep 300
        shot saving
        sleep 2700
        frames stop
        shot saved
        key lsk
        sleep 600
        key ok
        sleep 900
        shot messages
        key 5
        sleep 900
        shot drafts
        key lsk
        sleep 800
        shot opts
        key up
        sleep 300
        shot opts-last
        key rsk
        sleep 600
        key ok
        sleep 900
        shot viewer
        key lsk
        sleep 800
        shot vopts
    '''),
})


SETTINGS = MENU + '''
        key 7
        sleep 900
'''

FLOWS.update({
    # Messages > Settings and the lists under it
    'msg-set-lists': flow(MENU + '''
        frames all open
        key 7
        sleep 900
        frames stop
        shot settings
    ''' + shots('1:textmsgs rsk:back1 2:bcast rsk:back2 3:voicemail rsk:back3 4:sos rsk:back4 down:down2 down:down3 down:down4 down:wrap', 800)),

    # Sending options: each field, the pickers' values, the checkboxes, the service centre; Save
    'msg-set-sendopts': flow(SETTINGS + keys('1', 900) + '''
        frames all open
        key 1
        sleep 900
        frames stop
        shot form
    ''' + shots('ok:charsupport-list down:cs-down down:cs-down2 rsk:cs-cancel down:validity right:v1 right:v2 right:v3 '
                'right:v4 right:v5 right:v6 left:vleft down:type right:t1 right:t2 right:t3 down:replypath ok:rp-tick '
                'down:delivery ok:dr-tick ok:dr-untick down:keepcopy down:sc 9:sc-typed rsk:sc-clear down:wrap', 600) + '''
        frames all save
        key lsk
        sleep 300
        shot saving
        sleep 2500
        frames stop
        shot saved
        key 1
        sleep 900
        shot again
        key rsk
        sleep 900
        shot cancel
    '''),

    # the character support list: Unicode saved
    'msg-set-unicode': flow(SETTINGS + keys('1', 900) + keys('1', 900) + '''
        key ok
        sleep 900
        shot list
        key down
        sleep 500
        frames all choose
        key lsk
        sleep 1000
        frames stop
        shot chosen
        key lsk
        sleep 2500
        shot saved
        key 1
        sleep 900
        shot form
    '''),

    # Block number: its rows, a number typed, Options, Save
    'msg-set-block': flow(SETTINGS + keys('1', 900) + '''
        frames all open
        key 2
        sleep 900
        frames stop
        shot block
    ''' + shots('ok:ok-empty', 800) + '''
        sleep 2000
        shot after-ok
    ''' + shots('down:down 5:typed 5:typed2 down:down2 lsk:opts 2:add rsk:add-back down:o2 down:o3 rsk:opts-back', 700) + '''
        key lsk
        sleep 700
        frames all save
        key 1
        sleep 3000
        frames stop
        shot saved
        key 2
        sleep 900
        shot again
    '''),

    # Broadcast messages (settings): the form, Activation on, Receiving channels
    'msg-set-bcast': flow(SETTINGS + keys('2', 900) + '''
        shot form
    ''' + shots('right:on down:channels ok:ch-list rsk:ch-back down:lang', 700) + '''
        key rsk
        sleep 700
        shot back
        frames all save
        key lsk
        sleep 300
        shot saving
        sleep 2500
        frames stop
        shot saved
    '''),

    # Voicemail number: the voice server number's list and its options (the voice server's
    # editor, which Connect opens with none set, is not built)
    'msg-set-voicemail': flow(SETTINGS + keys('3', 900) + '''
        shot list
    ''' + shots('down:down 2:number lsk:opts down:opts-down rsk:opts-back rsk:back', 800)),

    # SOS messages: Sending options (Sending SOS on), Receiving options, Help
    'msg-set-sos': flow(SETTINGS + keys('4', 900) + '''
        shot list
    ''' + shots('1:sending right:on down:recipients down:repeats right:repeats-r rsk:back', 800) + '''
        sleep 2000
        shot back-later
    ''' + shots('2:receiving rsk:recv-back 3:help down:help-down rsk:help-back', 800)),

    # Broadcast messages (menu 8): Read (Archive, Temporary), Settings
    'msg-bcast': flow(MENU + '''
        key 8
        sleep 900
        shot list
    ''' + shots('1:read 1:archive right:temporary right:wrap rsk:back 2:temp rsk:back2 rsk:back3 2:settings rsk:back4', 800)),

    # Templates: the empty slots, Create, the editor and its options, Save; the list's options
    'msg-templates': flow(MENU + '''
        frames all open
        key 6
        sleep 900
        frames stop
        shot list
    ''' + shots('down:down down:d3 down:d4 down:d5 down:d6 up:up up:up2 lsk:create', 900) + '''
        sleep 1200
        shot title-scroll
        key 4
        key 4
        sleep 900
        shot typed
        key lsk
        sleep 800
        shot opts
        frames all save
        key 1
        sleep 3000
        frames stop
        shot saved
    ''' + shots('lsk:list-opts 2:edit rsk:edit-back', 900) + '''
        key lsk
        sleep 800
        key 1
        sleep 1000
        shot send
        key end
        sleep 900
        key lsk
        sleep 600
        key ok
        sleep 900
        key 6
        sleep 900
        shot list2
        key lsk
        sleep 800
        key 3
        sleep 800
        shot delete
        key lsk
        sleep 3000
        shot deleted
        key ok
        sleep 1000
        shot ok-empty
    '''),
})


def presses(key, n, gap=200, tag=None):
    """a key pressed n times within the multi-tap time-out, a shot after each press"""
    out = ''
    for i in range(n):
        out += '        key %s\n        sleep %d\n        shot %s%02d\n' % (key, gap, tag or 'k' + key + '-', i + 1)
    return out


BODY = CREATE + '''
        key down
        sleep 600
'''
POLSKI = '''
        key star 1500
        sleep 800
        key 2
        sleep 800
        key 2
        sleep 1200
'''
# T9 off, then # to abc (multi-tap Abc -> abc)
ABC = '''
        key hash 1500
        sleep 800
        key hash
        sleep 800
'''

FLOWS.update({
    # the message body's multi-tap lists with Character support GSM alphabet (the default):
    # only characters GSM 7-bit has (refs/hle/msg-*multitap-keys)
    'msg-multitap-keys': flow(BODY + ABC + ''.join(
        presses(k, n) + '        sleep 1500\n        key rsk 1500\n        sleep 800\n'
        for k, n in [('1', 16), ('2', 10), ('3', 8), ('4', 6), ('5', 6), ('6', 8), ('7', 8), ('8', 6), ('9', 7), ('0', 4)])),
    'msg-pl-multitap-keys': flow(BODY + POLSKI + ABC + ''.join(
        presses(k, n) + '        sleep 1500\n        key rsk 1500\n        sleep 800\n'
        for k, n in [('2', 10), ('3', 8), ('4', 6), ('5', 6), ('6', 8), ('7', 8), ('8', 6), ('9', 7)]) + '''
        key hash
        sleep 800
''' + ''.join(
        presses(k, n, tag='u' + k + '-') + '        sleep 1500\n        key rsk 1500\n        sleep 800\n'
        for k, n in [('2', 10), ('3', 8), ('4', 6), ('5', 6), ('6', 8), ('7', 8), ('8', 6), ('9', 7)])),
})

FLOWS.update({
    # the same lists in lower case (after a first letter: no capital at the sentence's start)
    'msg-multitap-lower': flow(BODY + ABC + ''.join(
        '        key 4\n        sleep 1500\n' + presses(k, n) + '        sleep 1500\n        key rsk 1500\n        sleep 800\n'
        for k, n in [('2', 11), ('3', 10), ('4', 8), ('5', 7), ('6', 9), ('7', 10), ('8', 8), ('9', 8)])),
})


def charset(downs):
    """Sending options > Character support: the list's row `downs` down, OK, Save; home"""
    return SETTINGS + keys('1', 900) + keys('1', 900) + '        key ok\n        sleep 900\n' + \
        '        key down\n        sleep 500\n' * downs + '''
        key lsk
        sleep 1000
        key lsk
        sleep 1500
        key end
        sleep 900
'''


TYPE_PL = POLSKI + ABC + '''
        key 2
        sleep 1500
        shot a
        key 5
        sleep 200
        shot l1
        key 5
        sleep 200
        key 5
        sleep 200
        key 5
        sleep 200
        shot l4
        sleep 1500
        shot l
        key 2
        key 2
        key 2
        key 2
        sleep 1500
        shot ogonek
        key rsk
        sleep 900
        shot clear1
        key rsk
        sleep 900
        shot clear2
        key down
        sleep 600
        shot down
'''

FLOWS.update({
    # Unicode: 402 UCS2 characters from the start, the language's own letters (ł, ą)
    'msg-unicode': flow(charset(1) + BODY + '        shot body\n' + TYPE_PL),
    # Auto: GSM until a letter it has not, UCS2 while one is there
    'msg-auto': flow(charset(2) + BODY + '        shot body\n' + TYPE_PL),
    # GSM alphabet (the default): the Polish keys give only GSM characters
    'msg-gsm': flow(BODY + '        shot body\n' + TYPE_PL),
})

FLOWS.update({
    # the Offline profile: sending answers that it must be deactivated
    'msg-offline': flow('''
        key lsk
        sleep 500
        key 9
        sleep 600
        key 1
        sleep 600
    ''' + keys('down ' * 5, 300) + keys('lsk', 600) + '''
        key 1
        sleep 2500
        key end
        sleep 900
        shot offline
        key lsk
        sleep 600
        key 5
        sleep 900
        key 1
        sleep 900
    ''' + NUMBER + HI + '''
        frames all send
        key ok
        sleep 600
        frames stop
        shot send
        sleep 2500
        shot later
        key rsk
        sleep 900
        shot cancel
        key ok
        sleep 600
        shot again
        key lsk
        sleep 600
        shot deactivate
    '''),
})


def theme(downs):
    """Settings > Display > Theme: `downs` rows down, Save, home"""
    return '''
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key 2
        sleep 600
    ''' + keys('down ' * downs, 300) + '''
        key lsk
        sleep 1500
        key end
        sleep 900
    '''


MENU5 = '''
        key lsk
        sleep 600
        key 5
        sleep 900
'''


def themed(downs):
    """the boxes, the viewer, its options, Delete multiple, the editor and sending, in a theme"""
    return flow(theme(downs) + receive(('5550003', 'First'), ('5550004', 'Second 5551234 call me')) + MENU5 + '''
        shot messages
        key 2
        sleep 900
        shot inbox
        key ok
        sleep 900
        shot viewer
        key lsk
        sleep 800
        shot vopts
        key rsk
        sleep 600
        key rsk
        sleep 800
        key lsk
        sleep 800
        key 5
        sleep 600
        key 1
        sleep 1000
        shot multiple
        key rsk
        sleep 800
        key rsk
        sleep 800
        key 1
        sleep 900
    ''' + NUMBER + HI + '''
        shot editor
        key ok
        sleep 600
        shot sending
        sleep 3000
        shot sent
        key 6
        sleep 900
        shot templates
        key rsk
        sleep 800
        key 7
        sleep 900
        key 1
        sleep 900
        key 1
        sleep 900
        shot sendopts
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot checkbox
    ''')


FLOWS.update({
    'msg-theme-skyline': themed(1),
    'msg-theme-emerald': themed(2),
})

FLOWS.update({
    # the sounds: a message arriving in the Inbox (its tone), "Message sent", "Deleted",
    # "Protection on", "Entry is empty" (none of these popups makes a sound: only the keys')
    'msg-sound': flow(receive(('5550003', 'First')) + MENU + '''
        key 2
        sleep 900
        record start arrive
        sms 5550004 Second
        sleep 6000
        record stop
        key rsk
        sleep 800
        key rsk
        sleep 800
    ''' + CREATE + NUMBER + HI + '''
        sleep 1000
        record start sent
        key ok
        sleep 4000
        record stop
        key 2
        sleep 900
        record start deleted
        key lsk
        sleep 800
        key 4
        sleep 4000
        record stop
        record start protect
        key lsk
        sleep 800
        key up
        sleep 300
        key ok
        sleep 2000
        record stop
        key rsk
        sleep 800
        key rsk
        sleep 800
        key 1
        sleep 900
        record start empty
        key ok
        sleep 800
        key lsk
        sleep 3000
        record stop
    '''),
})

# a number typed, the cursor moved two digits left, a digit put in there, the cursor moved
# right, Clear: each a shot 100 ms after the key (mmi/screens/numentry.ts)
CURSOR = ''.join('        key %s 60\n        sleep 90\n' % d for d in '5550011') + '        shot typed\n' + ''.join(
    '        key %s 60\n        sleep 40\n        shot %s\n' % (k, n)
    for n, k in (('l1', 'left'), ('l2', 'left'), ('ins', '9'), ('r1', 'right'), ('clr', 'rsk')))

FLOWS.update({
    # the cursor moving in a number: Sending options' Service centre, Block number's row, the To field
    'msg-set-sc-cursor': flow(SETTINGS + keys('1', 900) + keys('1', 900) + keys('down down down down down down', 600) + CURSOR),
    'msg-set-block-cursor': flow(SETTINGS + keys('1', 900) + keys('2', 900) + keys('down', 700) + CURSOR),
    'msg-create-to-cursor': flow(CREATE + CURSOR),
})
