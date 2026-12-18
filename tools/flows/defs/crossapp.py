"""Wave 3B: the apps working together.

Calls and messages from Contacts, the call log and Favourites, Copy to dialling screen, speed
dial, Add to Contacts, Message from a call's options, the Contacts picker other apps open,
contact names on the call screens, the call log and messages, a contact's own ringtone; the
Auto reject list and Messages' Block number in the call and message paths; Settings' call
features (fake call, auto redial, minute minder, alerts in call, show my number, Call barring's
Change password); and Contacts' leftovers (a phone contact's numbers in the list, long names and
views, Multi-phonebook, full memories).

Every flow boots (the idle screen at 15.24 s); `key end` on the idle screen keeps the light on.
The test contacts are plainly fictional, with 555 numbers.
"""

SEVEN = [('Adam', '5550003'), ('Bob', '5550004'), ('Carol', '5550005'), ('Dave', '5550006'),
         ('Eve', '5550007'), ('Frank', '5550008'), ('Grace', '5550009')]

BOOT = '''
        sleep 20000
        key end
        sleep 300
'''


def k(*ks, gap=600):
    """keys pressed one after another, `gap` ms after each"""
    return ''.join('        key %s\n        sleep %d\n' % (x, gap) for x in ks)


def s(name):
    return '        shot %s\n' % name


def fa(name):
    return '        frames all %s\n' % name


FS = '        frames stop\n'


def w(ms):
    return '        sleep %d\n' % ms


def fk(name, key, ms=1000, shot=True):
    """a key with every frame it causes, then a shot of the result"""
    return fa(name) + k(key, gap=ms) + FS + (s(name) if shot else '')


MT = {'2': 'abc', '3': 'def', '4': 'ghi', '5': 'jkl', '6': 'mno', '7': 'pqrs', '8': 'tuv', '9': 'wxyz',
      '0': ' '}


def typing(text, gap=60, wait=1000):
    """multi-tap letters (the field decides their case)"""
    out, last = [], None
    for ch in text:
        key = next(x for x, v in MT.items() if ch.lower() in v)
        if key == last:
            out.append('        sleep %d\n' % wait)
        for _ in range(MT[key].index(ch.lower()) + 1):
            out.append('        key %s\n        sleep %d\n' % (key, gap))
        last = key
    return ''.join(out) + w(1000)


def digits(n, gap=100):
    return ''.join('        key %s\n        sleep %d\n' % ({'*': 'star', '#': 'hash'}.get(c, c), gap) for c in n)


def flow(steps, pre=BOOT, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


MENU = k('lsk', gap=600)
CONTACTS = MENU + k('2', gap=900)
LIST = CONTACTS + k('1', gap=1500)
LOG = k('call', gap=800)

FLOWS = {
    # the Contact list's Options > Call and the view's: the call screens show the contact's name
    # after the SIM's icon; Send message puts the name in To
    'cross-contacts-call': flow(LIST + s('list') + k('lsk', gap=500) + fk('call', '2', 600)
                                + fa('call-on') + w(5000) + FS + s('incall') + fk('held', 'rsk', 800)
                                + w(2000) + s('held-gone') + fk('retrieved', 'rsk', 800) + w(2000)
                                + fk('end', 'end', 3000) + k('end', gap=300) + LIST + k('down', 'ok', gap=1000)
                                + s('view') + k('lsk', gap=500) + fk('view-call', '2', 600) + w(4000)
                                + s('view-incall') + k('end', gap=3000) + k('end', gap=300) + s('idle'),
                                adn=SEVEN),

    'cross-contacts-msg': flow(LIST + k('down', gap=300) + k('lsk', gap=500) + fk('msg', '3', 800)
                               + typing('Hi') + s('typed') + k('lsk', gap=600) + fk('send', '1', 3500) + w(1000)
                               + s('sent') + k('end', gap=300) + LIST + k('down', 'down', 'ok', gap=1000)
                               + k('lsk', gap=500) + fk('view-msg', '3', 800) + k('end', gap=600) + s('end')
                               + MENU + k('5', gap=900) + k('3', gap=900) + s('sentbox'),
                               adn=SEVEN),

    # Favourites: a slot's Call and Send message; 2-9 held on the idle screen (speed dial)
    'cross-fav': flow(CONTACTS + k('3', gap=900) + k('ok', gap=1500) + k('ok', gap=1500) + s('fav')
                      + k('lsk', gap=600) + fk('call', '1', 600) + w(4000) + s('incall')
                      + k('end', gap=3000) + k('end', gap=300)
                      + CONTACTS + k('3', gap=900) + k('lsk', gap=600) + fk('msg', '2', 800) + k('end', gap=600)
                      + fa('speed') + '        down 2\n' + w(1500) + '        up 2\n' + w(600) + FS + s('speed')
                      + w(4000) + s('speed-incall') + k('end', gap=3000) + k('end', gap=300)
                      + fa('speed9') + '        down 9\n' + w(1500) + '        up 9\n' + w(600) + FS + s('speed9'),
                      adn=SEVEN),

    # a call from a saved contact: its name on the ring screen, in call, on Held / Retrieved; the
    # call log's row; a missed call's card with the name
    'cross-ring-name': flow(fa('ring') + '        call 5550004\n' + w(2000) + FS + s('ring')
                            + fk('accept', 'lsk', 1500) + fk('end', 'end', 3000) + k('end', gap=300)
                            + '        call 5550005\n' + w(2000) + s('ring2') + fa('missed') + '        hangup\n'
                            + w(3000) + FS + s('missed-card') + fk('view', 'lsk', 1000) + k('end', gap=300)
                            + LOG + s('recent') + k('down', gap=300) + s('recent2') + k('right', gap=600)
                            + s('missed') + k('right', gap=600) + s('received'),
                            adn=SEVEN),

    # the call log on a saved contact's row: its options, its calls (View), their options, View
    # contact details (the contact's view and its options)
    'cross-log-contact': flow('        call 5550004\n' + w(2000) + k('rsk', gap=3000) + k('end', gap=300)
                              + LOG + s('recent') + fk('opts', 'lsk', 500)
                              + k('down', 'down', 'down', 'down', 'down', gap=300) + s('opts6')
                              + k('down', 'down', 'down', gap=300) + s('opts9') + k('rsk', gap=500)
                              + fk('view', 'ok', 800) + fk('view-opts', 'lsk', 500)
                              + k('down', 'down', 'down', 'down', gap=300) + s('view-opts5')
                              + k('down', 'down', 'down', gap=300) + s('view-opts8') + k('rsk', gap=500)
                              + k('rsk', gap=800) + k('lsk', gap=500) + fk('details', '6', 1500)
                              + fk('details-opts', 'lsk', 600) + k('rsk', gap=500) + k('down', gap=400)
                              + s('details-down') + fk('details-back', 'rsk', 800) + k('end', gap=300) + s('idle'),
                              adn=SEVEN),

    # the call log on a number not saved: Call, Send message, Copy to dialling screen, Create
    # contact (End on its form asks "Save?")
    'cross-log-number': flow('        call 5550099\n' + w(2000) + k('rsk', gap=3000) + k('end', gap=300)
                             + LOG + k('lsk', gap=500) + fk('call', '2', 600) + w(1500) + s('calling')
                             + k('rsk', gap=3000) + k('end', gap=300)
                             + LOG + k('lsk', gap=500) + fk('msg', '3', 800) + k('end', gap=600)
                             + LOG + k('lsk', gap=500) + fk('copy', '8', 800) + k('rsk', gap=400) + s('copy-clear')
                             + k('end', gap=600) + LOG + k('lsk', gap=500) + fk('create', '6', 900)
                             + k('down', gap=400) + s('create-down') + fk('create-ok', 'lsk', 900)
                             + fk('create-end', 'end', 800) + fk('create-no', 'rsk', 800) + s('idle'),
                             adn=SEVEN),

    # Create contact from the call log (a phone contact with the number as its Telephone), then
    # another number's Update existing: the phone's contacts to pick from, the form with the number
    # added; the Contact list then shows the contact's numbers as "< number >"
    'cross-log-create': flow('        call 5550099\n' + w(2000) + k('rsk', gap=3000) + k('end', gap=300)
                             + LOG + k('lsk', gap=500) + k('6', gap=900) + k('down', gap=400) + k('lsk', gap=900)
                             + typing('Zed') + s('named') + fk('save', 'ok', 1500) + w(1000) + s('saved')
                             + k('end', gap=300) + LOG + s('log') + k('end', gap=300)
                             + '        call 5550098\n' + w(2000) + k('rsk', gap=3000) + k('end', gap=300)
                             + LOG + k('lsk', gap=500) + k('down', 'down', 'down', 'down', 'down', 'down', gap=300)
                             + fk('update', 'ok', 1500) + fk('update-pick', 'ok', 1500) + k('down', gap=400)
                             + s('update-down') + fk('update-form', 'ok', 1500) + fk('update-opts', 'lsk', 600)
                             + fk('update-save', '1', 1500) + w(1000) + s('updated')
                             + k('end', gap=300) + LOG + s('log2') + k('end', gap=300)
                             + LIST + s('list') + k('up', gap=600) + s('list-zed') + fk('right', 'right', 600)
                             + fk('right2', 'right', 600) + fk('left', 'left', 600) + fk('view', 'ok', 1000)
                             + k('down', gap=400) + s('view-down') + k('down', gap=400) + s('view-down2'),
                             adn=SEVEN),

    # messages from a saved contact: the card, the Inbox's row and the viewer show the name
    'cross-msg-name': flow(fa('card') + '        sms 5550004 Hello from Bob\n' + w(6000) + FS + s('card')
                           + fk('read', 'lsk', 1000) + k('rsk', gap=600) + k('end', gap=500)
                           + MENU + k('5', gap=900) + k('2', gap=900) + s('inbox')
                           + fk('view', 'ok', 800),
                           adn=SEVEN),

    # in a call: Options > Contacts, View contact details, Message (its submenu), New call's
    # Search (the Contact list); End in each returns to the call
    'cross-incall': flow('        call 5550004\n' + w(2000) + k('lsk', gap=1500) + k('lsk', gap=500)
                         + fk('contacts', '6', 1500) + k('down', gap=400) + s('contacts-down')
                         + fk('contacts-end', 'end', 800) + k('lsk', gap=500) + fk('details', '7', 1500)
                         + fk('details-end', 'end', 800) + k('lsk', gap=500) + k('up', 'up', gap=300)
                         + s('opts-9') + fk('msg-sub', 'right', 800) + k('down', gap=300) + s('msg-sub2')
                         + fk('inbox', 'ok', 1500) + fk('inbox-end', 'end', 800)
                         + k('lsk', gap=500) + k('up', 'up', gap=300) + k('right', gap=800)
                         + fk('msg', 'ok', 1500) + digits('555') + s('typed')
                         + fk('msg-end', 'end', 800)
                         + k('lsk', gap=500) + fk('newcall', '5', 800) + fk('search', 'lsk', 1500)
                         + k('down', gap=400) + fk('chosen', 'ok', 1500) + fk('chosen-exit', 'rsk', 800)
                         + k('end', gap=3000) + s('ended'),
                         adn=SEVEN),

    # Messages > Create message > Add recipients > Contact list: the Contacts app as a picker;
    # the chosen contact's name in To
    'cross-pick': flow(MENU + k('5', gap=900) + k('1', gap=1000) + k('lsk', gap=600) + s('opts')
                       + fk('add', '1', 800) + fk('pick', '1', 1500) + k('down', gap=400) + s('pick-down')
                       + fk('pick-opts', 'lsk', 600) + k('rsk', gap=600) + fk('chosen', 'ok', 1500)
                       + k('down', gap=600) + s('body') + k('up', gap=600) + s('to') + fk('to-ok', 'ok', 800)
                       + fk('pick2', '1', 1500) + k('down', 'down', gap=400) + fk('chosen2', 'ok', 1500)
                       + fk('clear', 'rsk', 600) + fk('clear2', 'rsk', 600),
                       adn=SEVEN),
}

# Settings > Applications > Call > All calls > Auto reject
AUTOREJECT = MENU + k('9', '6', '1', '1') + k('2', gap=800)

FLOWS.update({
    # Auto reject's Create: the "Create reject number" form (Number, Match criteria), its options,
    # Save; the list with the number; a call from it: "Rejected" instead of the ring, then the
    # missed call card
    'cross-reject-create': flow(AUTOREJECT + s('list') + fk('opts', 'lsk', 600) + fk('create', '2', 1000)
                                + fa('marquee') + w(3000) + FS + s('marquee')
                                + fa('type') + digits('5550004', 200) + FS + s('typed') + fk('clear', 'rsk', 400)
                                + digits('4', 200) + fk('match', 'down', 600) + fk('match-opts', 'lsk', 600)
                                + k('rsk', gap=600) + fk('match-list', 'ok', 800) + k('down', gap=300) + s('match-down')
                                + fk('match-chosen', 'lsk', 1000) + k('ok', gap=800) + s('match-again')
                                + k('rsk', gap=800) + s('match-back') + fk('number', 'up', 600)
                                + fk('number-opts', 'lsk', 600) + k('down', gap=300) + s('number-opts2')
                                + k('up', gap=300) + fk('save', '1', 3000) + k('down', gap=300) + s('list-down')
                                + fk('row-opts', 'lsk', 600) + k('down', 'down', 'down', 'down', gap=300) + s('row-opts5')
                                + k('rsk', gap=600) + k('up', gap=300) + fk('unknown-opts', 'lsk', 600)
                                + k('rsk', gap=600) + k('end', gap=600)
                                + fa('rejected') + '        call 5550004\n' + w(500) + '        light 4000 10\n' + FS
                                + s('card') + fk('view', 'lsk', 1000) + k('end', gap=300) + LOG + s('recent')),

    # Starts with, Edit, Delete, unticking: which calls the list rejects
    'cross-reject-rules': flow(AUTOREJECT + k('lsk', gap=600) + k('2', gap=1000) + digits('444', 200)
                               + k('down', gap=600) + k('ok', gap=800) + k('down', gap=300) + k('lsk', gap=1000)
                               + k('lsk', gap=600) + k('2', gap=3000) + s('starts')
                               + k('end', gap=600) + '        call 4440001\n' + w(4000) + s('rejected')
                               + k('end', gap=300) + '        call 5440001\n' + w(3000) + s('rings') + k('rsk', gap=3000)
                               + k('end', gap=300) + AUTOREJECT + k('down', gap=300) + k('lsk', gap=600)
                               + fk('edit', '3', 1000) + fk('edit-match', 'down', 600) + k('ok', gap=800)
                               + k('down', gap=300) + k('lsk', gap=1000) + s('ends') + k('lsk', gap=600)
                               + fk('edit-save', '2', 3000) + k('end', gap=600)
                               + '        call 5550444\n' + w(4000) + s('ends-rejected') + k('end', gap=300)
                               + AUTOREJECT + k('down', gap=300) + fk('untick', 'ok', 400) + fk('back-q', 'rsk', 600)
                               + fk('back-yes', 'lsk', 1500) + k('end', gap=600) + '        call 5550444\n' + w(3000)
                               + s('unticked-rings') + k('rsk', gap=3000) + k('end', gap=300)
                               + AUTOREJECT + k('down', gap=300) + k('lsk', gap=600) + fk('delete', '4', 2500)
                               + k('end', gap=300)),

    # the call log's Add to reject list ("Save?", Yes: "Saved"); the list shows a contact by name; a
    # rejected contact's call shows its name
    'cross-reject-log': flow('        call 5550004\n' + w(2000) + k('rsk', gap=3000) + k('end', gap=300)
                             + LOG + k('lsk', gap=500) + fk('reject-q', '8', 600) + fk('reject-yes', 'lsk', 1500)
                             + k('end', gap=300) + AUTOREJECT + s('list') + k('end', gap=600)
                             + fa('call') + '        call 5550004\n' + w(5000) + FS + s('card')
                             + k('rsk', gap=600) + LOG + s('recent') + k('lsk', gap=500) + k('8', gap=600)
                             + fk('again-q', 'lsk', 1500),
                             adn=SEVEN),
})

# Settings > Applications > Call > Fake call
FAKE = MENU + k('9', '6', '1') + k('3', gap=800)


def hold(key, ms=1500, after=600):
    return '        down %s\n' % key + w(ms) + '        up %s\n' % key + w(after)


FLOWS.update({
    # Fake call: the hot key On; down held on the idle screen: "Fake call activated", the call from
    # "Unknown" when the timer runs out (10 seconds), Accept, the call, End
    'cross-fake': flow(FAKE + s('fake') + fk('hotkey', '1', 800) + fk('hotkey-save', 'lsk', 1000)
                       + k('end', gap=600) + fa('activate') + hold('down', 1500, 600) + FS + s('activated')
                       + fa('ring') + '        record start ring\n' + '        light 13000 10\n' + FS + s('ring')
                       + fk('accept', 'lsk', 1500) + '        record stop\n' + w(1500) + s('incall') + fk('options', 'lsk', 600)
                       + k('rsk', gap=600) + fk('end', 'end', 1500) + s('after') + LOG + s('log')),

    # the fake call's other ways: Cancel while it waits, Reject when it rings, End in the call
    # after a while; the timer at 5 seconds
    'cross-fake-cancel': flow(FAKE + k('1', 'lsk', gap=800) + k('end', gap=600) + hold('down', 1500, 600)
                              + fk('cancel', 'rsk', 800) + w(12000) + s('nothing')
                              + FAKE + fk('timer', '2', 800) + k('up', gap=300) + s('timer-5') + fk('timer-save', 'lsk', 1000)
                              + k('end', gap=600) + hold('down', 1500, 0) + fa('ring5') + w(6000) + FS + s('ring5')
                              + fk('reject', 'rsk', 1500) + s('rejected') + hold('down', 1500, 0) + w(6000)
                              + fk('end-ring', 'end', 1500) + s('end-ring')),
})

VOICE = MENU + k('9', '6', '1') + k('2', gap=800)


def dial(number, gap=100):
    return digits(number, gap)


FLOWS.update({
    # Auto redial On, the far end busy: "Connecting..." with the busy tone, then "Redialling", the
    # call made again until it gets through (busy off)
    'cross-redial': flow(VOICE + k('4', gap=800) + k('lsk', gap=800) + k('1', gap=1000) + k('end', gap=600)
                         + '        busy on\n' + dial('5550004') + fa('busy') + k('call', gap=0)
                         + '        light 30000 10\n' + FS + s('b30') + fa('redial') + '        light 13000 10\n' + FS
                         + s('redialling') + fa('redial2') + '        light 31000 10\n' + FS + s('b74')
                         + '        busy off\n' + fa('through') + '        light 70000 10\n' + FS + s('through')
                         + fa('ended') + k('end', gap=3000) + FS + s('ended')),

    # Auto redial Off (the default): the busy far end, for as long
    'cross-redial-off': flow('        busy on\n' + dial('5550004') + fa('busy') + k('call', gap=0)
                             + '        light 30000 10\n' + FS + s('b30') + fa('more') + '        light 30000 10\n'
                             + FS + s('b60')),
})

ALLCALLS = MENU + k('9', '6', '1') + k('1', gap=800)

FLOWS.update({
    # Call status tones > Minute minder: a beep in a call as each minute comes round
    'cross-minder': flow(ALLCALLS + k('4', gap=800) + k('down', 'ok', 'lsk', gap=600) + k('1', gap=1000) + k('end', gap=600)
                         + dial('5550004') + k('call', gap=4500) + s('incall')
                         + '        record start minder\n' + w(126000) + '        record stop\n' + s('incall-126')
                         + k('end', gap=3000)),

    # Alerts during calls: a message arriving in a call, with the setting On (the default), then Off
    'cross-alerts': flow(dial('5550004') + k('call', gap=4500) + '        record start on\n'
                         + '        sms 5550005 During the call\n' + w(8000) + '        record stop\n'
                         + k('end', gap=3000) + k('end', gap=300)
                         + ALLCALLS + k('5', gap=800) + k('lsk', gap=600) + k('1', gap=1000) + k('end', gap=600)
                         + dial('5550004') + k('call', gap=4500) + '        record start off\n'
                         + '        sms 5550005 Another one\n' + w(8000) + '        record stop\n'
                         + k('end', gap=3000)),

    # Show my number: Hide, then a call (what the phone shows does not change)
    'cross-shownumber': flow(ALLCALLS + k('1', gap=800) + k('down', 'down', gap=300) + k('lsk', gap=1000)
                             + k('end', gap=600) + dial('5550004') + fa('call') + k('call', gap=4500) + FS
                             + s('incall') + k('end', gap=3000) + s('ended')),

    # Call barring > Options > Change password: the old password, the new one twice, the network
    'cross-barring-pw': flow(VOICE + k('2', gap=800) + fk('opts', 'lsk', 600) + fk('change', '2', 800)
                             + digits('0000', 200) + s('old') + fk('old-ok', 'ok', 800) + digits('1234', 200)
                             + fk('new-ok', 'ok', 800) + digits('1234', 200) + fa('wait') + k('ok', gap=2000)
                             + s('confirm-ok') + '        light 36000 10\n' + FS + s('t38')),
})

MSGS = MENU + k('5', gap=900)

FLOWS.update({
    # Messages > Settings > Text messages > Block number: a message from a blocked number never shows
    # (no envelope, no card) and is not kept; another's arrives as usual
    'cross-block': flow(MSGS + k('7', '1', gap=900) + k('2', gap=900) + digits('5550004', 200)
                        + k('lsk', gap=700) + k('1', gap=3000) + k('end', gap=600)
                        + fa('blocked') + '        sms 5550004 Blocked hello\n' + '        light 8000 10\n' + FS
                        + s('after') + MSGS + s('messages') + k('2', gap=900) + s('inbox') + k('end', gap=600)
                        + fa('other') + '        sms 5550005 Not blocked\n' + w(8000) + FS + s('other')),
})

FLOWS.update({
    # a phone contact's own ringtone: Add details > Caller ringtone > Ringtone > Default melodies
    # (the melodies previewed), the form with it; a call from the contact rings with it
    'cross-ringtone': flow(CONTACTS + k('2', gap=900) + typing('Ann') + k('down', gap=400) + digits('5550011')
                           + k('lsk', gap=600) + k('2', gap=900) + k('down', 'down', 'down', 'down', gap=300)
                           + fk('ringtone', 'lsk', 900) + fk('melodies', 'lsk', 900)
                           + '        record start preview\n' + fk('melodies-down', 'down', 1500)
                           + '        record stop\n' + fk('chosen', 'lsk', 1200) + k('down', gap=400) + s('form-down')
                           + k('lsk', gap=600) + fk('saved', '1', 1500) + k('end', gap=600)
                           + fa('ring') + '        record start ring\n' + '        call 5550011\n' + w(6000)
                           + '        record stop\n' + FS + s('ring') + k('rsk', gap=3000) + k('end', gap=300)
                           + CONTACTS + k('1', gap=1500) + k('up', gap=600) + fk('view', 'ok', 1000)
                           + k('down', 'down', gap=400) + s('view-ringtone')),
})

FULL_SIM = [('Name %03d' % i, '555%04d' % i) for i in range(1, 251)]
LONG = [('Adam', '5550003'), ('Bartholomew Xy', '5550014'), ('Wilhelmina Zed', '5550015')]

FLOWS.update({
    # the SIM's 250 records full: a new contact for the SIM; Copy all to the phone fills its 200
    'cross-full': flow(MENU + k('2', '5', gap=900) + k('2', gap=900) + k('down', gap=300) + k('lsk', gap=1500)
                       + k('rsk', gap=600) + fk('sim-create', '2', 3000) + s('sim-create-3s') + fk('sim-back', 'rsk', 800)
                       + k('5', gap=900) + k('4', gap=900) + fk('copy', '1', 3000)
                       + k('lsk', gap=700) + fa('copying') + k('1', gap=0) + '        light 14000 100\n' + FS
                       + s('copied') + w(2500) + s('management') + k('2', gap=900) + k('up', gap=300) + k('lsk', gap=1500)
                       + s('save-phone') + k('rsk', gap=600)
                       + fk('phone-create', '2', 3000) + s('phone-create-3s') + fk('phone-back', 'rsk', 800),
                       adn=FULL_SIM),

    # names wider than a row: the list (unhighlighted cut, highlighted scrolling), the view, a call
    # and the call log
    'cross-long-name': flow(LIST + s('list') + fa('marquee') + k('down', gap=3000) + FS + s('long')
                            + fk('view', 'ok', 3000) + k('end', gap=600)
                            + fa('ring') + '        call 5550014\n' + w(4000) + FS + s('ring') + k('lsk', gap=1500)
                            + s('incall') + k('end', gap=3000) + k('end', gap=300) + LOG + s('log')
                            + fa('log-marquee') + w(3000) + FS + s('log-3s'),
                            adn=LONG),
})

FLOWS.update({
    # Management > Multi-phonebook > Phonebook list: Create (the name popup), Save, the list and its
    # options (Create phonebook, Delete phonebook, Rename)
    'cross-phonebook': flow(CONTACTS + k('5', '3', gap=900) + fk('list', '2', 900) + fk('create', 'lsk', 1000)
                            + fa('marquee') + w(2500) + FS + s('marquee') + typing('Fam') + s('typed')
                            + fk('opts', 'lsk', 700) + fk('saved', '1', 2500) + fk('list-opts', 'lsk', 700)
                            + fk('rename', '3', 1000) + typing('ily') + fk('rename-opts', 'lsk', 700)
                            + fk('renamed', '1', 2500) + k('lsk', gap=700) + fk('delete', '2', 1000)
                            + fk('delete-yes', 'lsk', 2500) + fk('back', 'rsk', 800)),
})

FLOWS.update({
    # a call to the voice server (1 held): the call screens name it, with the voicemail icon (3C's
    # editor first, none set: "Voice server not entered", the name and number typed, OK calls)
    'cross-voicemail': flow(hold('1', 1500, 2600) + typing('Mail') + k('down', gap=600) + digits('5550090')
                            + fa('call') + k('ok', gap=1500) + FS + s('dialling') + w(4000) + s('incall')
                            + k('end', gap=3000) + s('ended') + fa('again') + hold('1', 1500, 1000) + FS + w(3500) + s('again')
                            + k('end', gap=3000) + k('end', gap=300) + LOG + s('log')),
})

FLOWS.update({
    # digits on the ring screen: the "Enter number" box over it (3A's finding)
    'cross-ring-digits': flow('        call 5550004\n' + w(2000) + s('ring') + fk('digit', '5', 800) + fk('digit2', '6', 800)
                              + w(1000) + s('blink') + fk('clear', 'rsk', 800) + fk('clear2', 'rsk', 800)
                              + fk('digit3', '7', 800) + fk('opts', 'lsk', 800) + fk('opts-back', 'rsk', 800)
                              + fk('accept', 'call', 1500) + w(1000) + s('incall') + k('end', gap=3000), adn=SEVEN),

    # a call missed while the Missed calls list is open: no card, the list shows it (3A's finding)
    'cross-missed-list': flow('        call 5550099\n' + w(2000) + '        hangup\n' + w(3000) + k('end', gap=600)
                              + LOG + k('right', gap=800) + s('missed-list') + fa('missed')
                              + '        call 5550098\n' + w(2000) + '        hangup\n' + w(4000) + FS + s('after')
                              + k('rsk', gap=800) + s('back') + k('end', gap=800) + s('idle')),
})

# a number typed, the cursor moved two digits left, a digit put in there, the cursor moved
# right, Clear: each a shot 100 ms after the key (mmi/screens/numentry.ts)
CURSOR = ''.join('        key %s 60\n        sleep 90\n' % d for d in '5550011') + '        shot typed\n' + ''.join(
    '        key %s 60\n        sleep 40\n        shot %s\n' % (k, n)
    for n, k in (('l1', 'left'), ('l2', 'left'), ('ins', '9'), ('r1', 'right'), ('clr', 'rsk')))

FLOWS.update({
    # Create reject number's Number: the cursor moves in it (refs/hle/cross-reject-cursor)
    'cross-reject-cursor': flow(AUTOREJECT + k('lsk', gap=600) + k('2', gap=1000) + CURSOR),
})
