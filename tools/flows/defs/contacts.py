"""Wave 2E: Contacts: the list and its search, viewing a contact, creating
and editing (SIM and phone forms), favourites, own numbers and management.

Flows that need a phonebook start with contacts already on the SIM (`'adn'`, tools/flows/
simcard.py); the names are plainly fictional and the numbers 555 ones. Every flow boots (the idle
screen at 15.24 s), and `key end` on the idle screen keeps the light on.
"""

BOOT = '''
        sleep 20000
        key end
        sleep 300
'''

# main menu 2: the Contacts list
MENU = BOOT + '''
        key lsk
        sleep 600
        key 2
        sleep 900
'''

SEVEN = [('Adam', '5550003'), ('Bob', '5550004'), ('Carol', '5550005'), ('Dave', '5550006'),
         ('Eve', '5550007'), ('Frank', '5550008'), ('Grace', '5550009')]


def flow(steps, pre=BOOT, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def keys(*ks, gap=300, shot=None):
    """keys pressed one after another, `gap` ms after each; a shot after each named `shot`-N"""
    out = []
    for i, k in enumerate(ks):
        out += ['key %s' % k, 'sleep %d' % gap]
        if shot:
            out.append('shot %s%d' % (shot, i + 1))
    return '\n'.join(out) + '\n'


MT = {'2': 'abc', '3': 'def', '4': 'ghi', '5': 'jkl', '6': 'mno', '7': 'pqrs', '8': 'tuv', '9': 'wxyz',
      '0': ' '}


def typing(s, gap=60, wait=1000):
    """multi-tap letters (the field decides their case): each letter's key pressed until it shows,
    `gap` ms apart; a letter on the same key as the one before waits for the time-out first"""
    out, last = [], None
    for ch in s:
        key = next(k for k, v in MT.items() if ch.lower() in v)
        if key == last:
            out.append('sleep %d' % wait)
        for _ in range(MT[key].index(ch.lower()) + 1):
            out += ['key %s' % key, 'sleep %d' % gap]
        last = key
    return '\n'.join(out) + '\n'


def digits(s, gap=100):
    """digits typed with their keys"""
    return '\n'.join('key %s\nsleep %d' % ({'*': 'star', '#': 'hash'}.get(c, c), gap) for c in s) + '\n'


FLOWS = {
    # the Contacts menu (main menu 2): opening, moving, wrapping, Back
    'contacts-menu': flow('''
        key lsk
        sleep 600
        frames all open
        key 2
        sleep 900
        frames stop
        shot menu
        frames all move
        key down
        sleep 300
        frames stop
        shot down
    ''' + keys('down', 'down', 'down', shot='down') + '''
        shot wrap
        key up
        sleep 300
        shot up-wrap
        frames all back
        key rsk
        sleep 600
        frames stop
        shot back
    '''),

    # no contacts: the list says so (Create / Back); Create asks where to save
    'contacts-empty': flow('''
        frames all open
        key 1
        sleep 900
        frames stop
        shot empty
        sleep 1000
        shot empty-1s
        key rsk
        sleep 600
        shot back
        key 1
        sleep 900
        shot again
        frames all create
        key lsk
        sleep 900
        frames stop
        shot create
        key rsk
        sleep 600
        shot create-back
    ''', pre=MENU),

    # seven contacts on the SIM: the list (Contacts 1), the cursor, every row, wrapping
    'contacts-list': flow('''
        frames all open
        key 1
        sleep 1500
        frames stop
        shot list
        sleep 400
        shot blink
        frames all move
        key down
        sleep 300
        frames stop
        shot down1
    ''' + keys('down', 'down', 'down', 'down', 'down', 'down', shot='downs') + keys('up', 'up', 'up', shot='ups') + '''
        frames all back
        key rsk
        sleep 600
        frames stop
        shot back
    ''', pre=MENU, adn=SEVEN),
}

# the Contact list (Contacts 1), seven contacts on the SIM. (The idle screen's right soft key
# opens it too: that key is wave 2A's, apps/entry.ts.)
LIST = MENU + '''
        key 1
        sleep 1500
'''

FLOWS.update({
    # typing a name's letters (multi-tap, Abc) moves the highlight to the first name from there;
    # Clear takes letters off, the last one gives Back again
    'contacts-search': flow('''
        frames all type
        key 3
        sleep 100
        frames stop
        shot d-pending
        sleep 900
        shot d
        key 2
        sleep 1000
        shot da
        key 9
        sleep 1000
        shot daw
        key rsk
        sleep 300
        shot clear1
        key rsk
        sleep 300
        shot clear2
        key rsk
        sleep 300
        shot clear3
        key rsk
        sleep 600
        shot back
        key 1
        sleep 1500
        key 4
        sleep 60
        key 4
        sleep 1000
        shot h
        key 9
        key 9
        sleep 1000
        shot hx
        key rsk 1500
        sleep 600
        shot clear-held
        key 3
        key 3
        key 3
        key 8
        sleep 1000
        shot fu
        key 0
        sleep 1000
        shot space
    ''', pre=LIST, adn=SEVEN),

    # the list's Options popup, every row, and Back
    'contacts-list-opts': flow('''
        key down
        sleep 300
        frames all open
        key lsk
        sleep 600
        frames stop
        shot opts
    ''' + keys(*['down'] * 10, shot='opt') + keys('up', shot='up') + '''
        frames all back
        key rsk
        sleep 600
        frames stop
        shot back
    ''', pre=LIST, adn=SEVEN),
})

FLOWS.update({
    # a contact's view (OK on Bob): its fields, the previous and next contacts (left / right, round
    # the ends), its Options, Back to the list
    'contacts-view': flow('''
        key down
        sleep 300
        frames all open
        key ok
        sleep 900
        frames stop
        shot view
        frames all move
        key down
        sleep 300
        frames stop
        shot number
        key down
        sleep 300
        shot down-wrap
        key up
        sleep 300
        shot up
        frames all next
        key right
        sleep 400
        frames stop
        shot next
        key left
        sleep 400
        shot prev
        key left
        sleep 400
        shot prev2
        key left
        sleep 400
        shot wrap-grace
        key right
        sleep 400
        shot wrap-adam
        frames all opts
        key lsk
        sleep 600
        frames stop
        shot opts
    ''' + keys('down', 'down', 'down', 'down', 'down', shot='opt') + '''
        key rsk
        sleep 600
        shot opts-back
        key down
        sleep 300
        key right
        sleep 400
        shot next-number
        key lsk
        sleep 600
        shot number-opts
        key up
        sleep 300
        shot number-opts-last
        key rsk
        sleep 600
        frames all back
        key rsk
        sleep 900
        frames stop
        shot back
    ''', pre=LIST, adn=SEVEN),
})

FLOWS.update({
    # Create contact with the default "Save new contacts to" (Phone): the phone form (Name, Mobile,
    # Telephone, Share contact), the title's marquee, typing, the fields' Options, Add details,
    # and Save
    # the number field's cursor: moved left past the start and right past the end, Clear at the
    # start, at the end again when the field is focused again, in a long number (the view scrolls)
    'contacts-number-cursor': flow('''
        key 2
        sleep 900
        key down
        sleep 400
    ''' + digits('5550011') + '''
        key left 60
        sleep 40
        shot l1
        key left 60
        sleep 40
        shot l2
        key left 60
        sleep 40
        shot l3
        key left 60
        sleep 40
        shot l4
        key left 60
        sleep 40
        shot l5
        key left 60
        sleep 40
        shot l6
        key left 60
        sleep 40
        shot l7
        key left 60
        sleep 40
        shot l8
        key left 60
        sleep 40
        shot l9
        key rsk 60
        sleep 40
        shot clear-at-start
        key right 60
        sleep 40
        shot r1
        key right 60
        sleep 40
        shot r2
        key right 60
        sleep 40
        shot r3
        key right 60
        sleep 40
        shot r4
        key right 60
        sleep 40
        shot r5
        key right 60
        sleep 40
        shot r6
        key right 60
        sleep 40
        shot r7
        key right 60
        sleep 40
        shot r8
        key right 60
        sleep 40
        shot r9
        key left 60
        sleep 40
        key left 60
        sleep 40
        key up 60
        sleep 400
        key down 60
        sleep 40
        shot back
        key 9 60
        sleep 40
        shot back-insert
    ''' + digits('12345678901234567890') + '''
        key left 60
        sleep 40
        shot long-l1
        key left 60
        sleep 40
        shot long-l2
        key left 60
        sleep 40
        shot long-l3
        key left 60
        sleep 40
        shot long-l4
        key left 60
        sleep 40
        shot long-l5
        key left 60
        sleep 40
        shot long-l6
        key 0 60
        sleep 40
        shot long-insert
        key rsk 60
        sleep 40
        shot long-clear
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        shot long-l12
        key left 60
        sleep 40
        shot long-l13
        key left 60
        sleep 40
        shot long-l14
        key left 60
        sleep 40
        shot long-l15
        key left 60
        sleep 40
        shot long-l16
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        shot long-l20
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        shot long-l25
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        key left 60
        sleep 40
        shot long-l30
        key right 60
        sleep 40
        shot long-r1
        key right 60
        sleep 40
        shot long-r2
        key right 60
        sleep 40
        shot long-r3
        key right 60
        sleep 40
        key right 60
        sleep 40
        key right 60
        sleep 40
        key right 60
        sleep 40
        key right 60
        sleep 40
        shot long-r8
        key 7 60
        sleep 40
        shot long-mid-insert
    ''', pre=MENU),

    'contacts-create': flow('''
        frames all open
        key 2
        sleep 900
        frames stop
        shot form
        frames all marquee
        sleep 2600
        frames stop
        shot marquee
    ''' + typing('Ann') + '''
        shot name
        sleep 1000
        shot name-blink
        key lsk
        sleep 600
        shot name-opts
        key rsk
        sleep 600
        frames all down
        key down
        sleep 400
        frames stop
        shot mobile
    ''' + digits('5550011') + '''
        shot mobile-typed
        key down
        sleep 400
        shot telephone
        key down
        sleep 400
        shot share
        key ok
        sleep 400
        shot share-ticked
        key ok
        sleep 400
        shot share-unticked
        key down
        sleep 400
        shot wrap
        key up
        sleep 400
        key up
        sleep 400
        shot up-telephone
        key lsk
        sleep 600
        shot number-opts
        key 2
        sleep 900
        shot add-details
    ''' + keys('down', 'down', 'down', 'down', shot='ad') + '''
        key rsk
        sleep 600
        shot ad-back
        key lsk
        sleep 600
        frames all save
        key 1
        sleep 150
        shot saving
        sleep 2850
        frames stop
        shot saved
        key 1
        sleep 1500
        shot list
        key ok
        sleep 1000
        shot view
    ''', pre=MENU),

    # Cancel on an empty field of a form with something typed asks "Save?" (with nothing typed it
    # just leaves): No, OK and End there; End on the form asks too; Yes saves
    'contacts-create-ask': flow('''
        key 2
        sleep 900
    ''' + typing('Bo') + '''
        key rsk
        sleep 400
        key rsk
        sleep 400
        shot cleared
        frames all cancel-empty
        key rsk
        sleep 600
        frames stop
        shot left-empty
        key 2
        sleep 900
    ''' + typing('Bo') + '''
        key down
        sleep 400
        frames all ask
        key rsk
        sleep 600
        frames stop
        shot ask
        frames all no
        key rsk
        sleep 900
        frames stop
        shot no
        key 2
        sleep 900
    ''' + typing('Bo') + '''
        key down
        sleep 400
        key rsk
        sleep 600
        frames all ok
        key ok
        sleep 900
        frames stop
        shot ok
        key 2
        sleep 900
    ''' + typing('Bo') + '''
        key down
        sleep 400
        key rsk
        sleep 600
        frames all ask-end
        key end
        sleep 900
        frames stop
        shot ask-end
        key lsk
        sleep 600
        key 2
        sleep 900
        key 2
        sleep 900
    ''' + typing('Bo') + '''
        frames all end
        key end
        sleep 900
        frames stop
        shot end
        frames all yes
        key lsk
        sleep 3000
        frames stop
        shot yes
        key 1
        sleep 1500
        shot list
    ''', pre=MENU),
})

# Management > Save new contacts to > SIM, then back in the Contacts menu
TO_SIM = MENU + '''
        key 5
        sleep 900
        key 2
        sleep 900
        key down
        sleep 300
        key lsk
        sleep 1500
        key rsk
        sleep 600
'''

FLOWS.update({
    # Save new contacts to SIM: the SIM form (Name, 14 characters; Number), its Options, the
    # limits, and Save ("Saved to SIM", the record count)
    'contacts-sim': flow('''
        frames all open
        key 2
        sleep 900
        frames stop
        shot form
        key lsk
        sleep 600
        shot name-opts
        key rsk
        sleep 600
    ''' + typing('Abcdefghijklmno', gap=60) + '''
        shot name-full
        key down
        sleep 400
        shot number
        key lsk
        sleep 600
        shot number-opts
        key rsk
        sleep 600
    ''' + digits('5550012345678901234567') + '''
        shot number-full
        key up
        sleep 400
        shot name-again
        frames all save
        key ok
        sleep 150
        shot saving
        sleep 2850
        frames stop
        shot saved
        key 1
        sleep 1500
        shot list
    ''', pre=TO_SIM),
})

MGMT = MENU + '''
        key 5
        sleep 900
'''

FLOWS.update({
    # Management: its list; View contacts on and Save new contacts to (radio lists: what Select
    # does); Multi-phonebook's three screens
    'contacts-mgmt': flow('''
        shot mgmt
    ''' + keys('down', 'down', 'down', 'down', shot='mgmt') + '''
        key down
        sleep 300
        frames all view-on
        key 1
        sleep 900
        frames stop
        shot view-on
        key down
        sleep 300
        shot view-on-down
        frames all view-on-select
        key lsk
        sleep 2500
        frames stop
        shot view-on-selected
        key 1
        sleep 900
        shot view-on-again
        key up
        sleep 300
        key lsk
        sleep 2500
        shot view-on-back
        frames all save-to
        key 2
        sleep 900
        shot save-to
        sleep 1500
        frames stop
        shot save-to-marquee
        key up
        sleep 300
        frames all save-to-select
        key lsk
        sleep 2500
        frames stop
        shot save-to-ask
        key 2
        sleep 900
        shot save-to-again
        key rsk
        sleep 600
        shot save-to-back
        key 3
        sleep 900
        shot multi
        key 1
        sleep 900
        shot style
        key rsk
        sleep 600
        key 2
        sleep 900
        shot phonebooks
        key rsk
        sleep 600
        frames all manage
        key 3
        sleep 600
        frames stop
        shot manage
        sleep 2500
        shot manage-gone
        key rsk
        sleep 600
        key 4
        sleep 900
        shot copy-all
        frames all copy-empty
        key 1
        sleep 600
        frames stop
        shot copy-empty
        sleep 2500
        key rsk
        sleep 600
        key 5
        sleep 900
        shot delete-all
        key ok
        sleep 400
        shot delete-all-tick
        key ok
        sleep 400
        key down
        sleep 300
        key ok
        sleep 300
        shot delete-tick-phone
        key ok
        sleep 300
        frames all nothing
        key lsk
        sleep 600
        frames stop
        shot nothing
        sleep 2500
        key down
        sleep 300
        key ok
        sleep 300
        frames all delete-empty
        key lsk
        sleep 600
        frames stop
        shot delete-empty
        sleep 2500
        shot delete-empty-gone
    ''', pre=MGMT),

    # Save new contacts to: Always ask: Create asks "Save to" (Phone, SIM) first
    'contacts-save-ask': flow('''
        key 2
        sleep 900
        key up
        sleep 300
        key lsk
        sleep 2500
        key rsk
        sleep 600
        frames all ask
        key 2
        sleep 900
        frames stop
        shot save-to
        key down
        sleep 300
        shot save-to-sim
        frames all sim
        key lsk
        sleep 900
        frames stop
        shot sim-form
        key rsk
        sleep 600
        shot back
        key 1
        sleep 900
        shot phone-form
        key rsk
        sleep 600
        shot phone-back
        key rsk
        sleep 600
        shot save-to-back
    ''', pre=MGMT),
})

FLOWS.update({
    # Edit from the list's Options (Adam): the SIM form with his name and number, a digit off the
    # number, Save ("Saved", then his view); Edit from the view's Options, Exit
    'contacts-edit': flow('''
        frames all open
        key lsk
        sleep 600
        key 7
        sleep 900
        frames stop
        shot edit
        key down
        sleep 400
        shot number
        key rsk
        sleep 400
        shot cleared
        key lsk
        sleep 600
        shot number-opts
        key rsk
        sleep 600
        frames all save
        key ok
        sleep 3000
        frames stop
        shot saved
        frames all view-edit
        key lsk
        sleep 600
        key 1
        sleep 900
        frames stop
        shot view-edit
        key lsk
        sleep 600
        shot name-opts
        frames all exit
        key 4
        sleep 900
        frames stop
        shot exit
        key rsk
        sleep 900
        shot list
    ''', pre=LIST, adn=SEVEN),

    # Delete from the list's Options ("Deleted" at once, no question), Delete contact from a view,
    # and Delete all from the list's Options with SIM ticked
    'contacts-delete': flow('''
        key down
        sleep 300
        key lsk
        sleep 600
        frames all delete
        key 5
        sleep 3000
        frames stop
        shot deleted
        key ok
        sleep 900
        key lsk
        sleep 600
        frames all delete-contact
        key 4
        sleep 3000
        frames stop
        shot contact-deleted
        key lsk
        sleep 600
        frames all delete-all
        key 6
        sleep 900
        frames stop
        shot delete-all
        key down
        sleep 300
        key down
        sleep 300
        key ok
        sleep 300
        frames all delete-sim
        key lsk
        sleep 3000
        frames stop
        shot all-deleted
    ''', pre=LIST, adn=SEVEN),
})

FAV = MENU + '''
        key 3
        sleep 900
'''

FLOWS.update({
    # Favourites: 1 Voice server (greyed), 2-9 Empty; Add picks from the Contact list ("Added"),
    # the slot's Options (Call, Send message, Change, Remove), Change, Remove ("Removed")
    'contacts-fav': flow('''
        shot fav
        key up
        sleep 300
        shot voice
        key up
        sleep 300
        shot nine
        key down
        sleep 300
        key down
        sleep 300
        frames all add
        key lsk
        sleep 1500
        frames stop
        shot picker
        key lsk
        sleep 600
        shot picker-opts
        key rsk
        sleep 600
        key down
        sleep 300
        key down
        sleep 300
        frames all added
        key ok
        sleep 3000
        frames stop
        shot added
        frames all opts
        key lsk
        sleep 600
        frames stop
        shot opts
    ''' + keys('down', 'down', 'down', shot='opt') + '''
        key down
        sleep 300
        frames all change
        key 3
        sleep 1500
        frames stop
        shot change
        key down
        sleep 300
        frames all changed
        key ok
        sleep 3000
        frames stop
        shot changed
        key down
        sleep 300
        frames all ok-empty
        key ok
        sleep 1500
        frames stop
        shot ok-empty
        key rsk
        sleep 900
        shot ok-empty-back
        key up
        sleep 300
        key lsk
        sleep 600
        frames all remove
        key 4
        sleep 3000
        frames stop
        shot removed
        key rsk
        sleep 600
        key 3
        sleep 900
        shot again
    ''', pre=FAV, adn=SEVEN),
})

FLOWS.update({
    # Own numbers (the SIM's MSISDN records): 1 Empty, 2 Empty, Edit / Back; the Edit form (Name,
    # Number), its Options, Save; a filled entry's Options (View, Edit), its view and its form
    'contacts-own': flow('''
        frames all open
        key 4
        sleep 900
        frames stop
        shot own
        key down
        sleep 300
        shot own-2
        key up
        sleep 300
        frames all edit
        key lsk
        sleep 900
        frames stop
        shot edit
        key lsk
        sleep 600
        shot name-opts
        key rsk
        sleep 600
    ''' + typing('Me') + '''
        shot name
        frames all down
        key down
        sleep 400
        frames stop
        shot number
    ''' + digits('5550001') + '''
        shot number-typed
        key lsk
        sleep 600
        shot number-opts
        key rsk
        sleep 600
        frames all save
        key ok
        sleep 3000
        frames stop
        shot saved
        frames all opts
        key lsk
        sleep 600
        frames stop
        shot opts
        frames all view
        key 1
        sleep 900
        frames stop
        shot view
        key rsk
        sleep 600
        shot view-back
        key lsk
        sleep 600
        key 2
        sleep 900
        shot edit-again
        key rsk
        sleep 600
        shot edit-back
    ''', pre=MENU),
})

FLOWS.update({
    # Copy to phone (a SIM contact, the list's Options 10): the number's type, then the phone's
    # form with the name and the number under that type (its default), Save: "Copy completed"
    'contacts-copy': flow('''
        key lsk
        sleep 600
        key up
        sleep 300
        frames all type
        key lsk
        sleep 900
        frames stop
        shot type
        key down
        sleep 300
        shot type-down
        frames all form
        key lsk
        sleep 900
        frames stop
        shot form
        key down
        sleep 400
        shot mobile
        key down
        sleep 400
        shot telephone
        key down
        sleep 400
        shot share
        key ok
        sleep 400
        shot share-ticked
        key ok
        sleep 400
        frames all save
        key lsk
        sleep 600
        key 1
        sleep 3000
        frames stop
        shot copied
        key down
        sleep 300
        shot list-down
        key ok
        sleep 900
        shot view
    ''', pre=LIST, adn=SEVEN[:3]),

    # Copy all: To phone with the SIM's contacts: every one ticked, its Options, Copy
    'contacts-copy-all': flow('''
        frames all all
        key 1
        sleep 1500
        frames stop
        shot copy-all
        key down
        sleep 300
        shot down
        key ok
        sleep 300
        shot untick
        key ok
        sleep 300
        frames all opts
        key lsk
        sleep 600
        frames stop
        shot opts
    ''' + keys('down', 'down', 'down', 'down', 'down', shot='opt') + '''
        key rsk
        sleep 600
        key lsk
        sleep 600
        frames all copy
        key 1
        sleep 6000
        frames stop
        shot copied
        key rsk
        sleep 600
        key 1
        sleep 1500
        shot list
    ''', pre=MGMT + '''
        key 4
        sleep 900
''', adn=SEVEN[:3]),
})

FLOWS.update({
    # a phone contact's details: Add details (Fax: a field after Telephone), Change type (Select
    # type), Delete details, Save
    'contacts-details': flow('''
        key 2
        sleep 900
    ''' + typing('Dee') + '''
        key down
        sleep 400
    ''' + digits('5550021') + '''
        key lsk
        sleep 600
        frames all add-fax
        key 2
        sleep 900
        frames stop
        shot add-details
        key down
        sleep 300
        key down
        sleep 300
        frames all fax
        key lsk
        sleep 900
        frames stop
        shot fax
    ''' + digits('5550023') + '''
        shot fax-typed
        key lsk
        sleep 600
        shot fax-opts
        frames all change-type
        key 4
        sleep 900
        frames stop
        shot select-type
        key down
        sleep 300
        frames all changed
        key lsk
        sleep 900
        frames stop
        shot changed
        key lsk
        sleep 600
        frames all delete-details
        key 3
        sleep 900
        frames stop
        shot deleted
        frames all save
        key ok
        sleep 3000
        frames stop
        shot saved
        key 1
        sleep 1500
        shot list
        key ok
        sleep 900
        shot view
    ''', pre=MENU),
})


def themed(downs):
    """Settings > Display > Theme: `downs` rows down (1 Skyline, 2 Emerald), Save; then the idle
    screen and the Contacts menu"""
    return BOOT + '''
        key lsk
        sleep 600
        key 9
        sleep 900
        key 2
        sleep 900
        key 2
        sleep 900
''' + 'key down\nsleep 300\n' * downs + '''
        key lsk
        sleep 1500
        key end
        sleep 900
        key lsk
        sleep 600
        key 2
        sleep 900
'''


TOUR = '''
        shot menu
        key 1
        sleep 1500
        shot list
        key 3
        sleep 100
        shot pending
        sleep 1000
        shot typed
        key down
        sleep 300
        shot down
        key lsk
        sleep 600
        shot opts
        key rsk
        sleep 600
        key ok
        sleep 900
        shot view
        key down
        sleep 300
        shot view-number
        key end
        sleep 900
        key lsk
        sleep 600
        key 2
        sleep 900
        key 2
        sleep 900
        shot form
''' + typing('Al') + '''
        shot name
        key down
        sleep 400
''' + digits('555') + '''
        shot number
        key down
        sleep 400
        key down
        sleep 400
        shot share
        key ok
        sleep 400
        shot share-ticked
        key up
        sleep 400
        key lsk
        sleep 600
        shot form-opts
        key rsk
        sleep 600
        key rsk
        sleep 600
        shot ask
        key rsk
        sleep 900
        key 3
        sleep 900
        shot fav
        key rsk
        sleep 600
        key 5
        sleep 900
        shot mgmt
        key 2
        sleep 900
        shot save-to
        key rsk
        sleep 600
        key 5
        sleep 900
        key down
        sleep 300
        key ok
        sleep 300
        shot delete-all
        key lsk
        sleep 600
        shot nothing
'''

FLOWS.update({
    # the Contacts screens in the other two themes (Display > Theme, wave 2J)
    'contacts-theme-skyline': flow(TOUR, pre=themed(1), adn=SEVEN),
    'contacts-theme-emerald': flow(TOUR, pre=themed(2), adn=SEVEN),
})
