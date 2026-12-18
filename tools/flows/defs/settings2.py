"""Wave 2K, Settings part 2: Security (phone lock, SIM lock, PIN lock,
privacy lock, the passwords and PINs, mobile tracker, FDN without a SIM), Applications' call
settings, Network, Memory and Reset, and where each setting shows elsewhere (the phone lock and
the PIN at power-on, the privacy lock in front of the apps it protects).

Every flow starts from a fresh phone; the menus are reached by digits."""


def keys(seq, gap=600):
    """`key K` then `sleep gap` for each key of a space-separated list"""
    return ''.join('        key %s\n        sleep %d\n' % (k, gap) for k in seq.split())


def typ(digits, gap=300):
    return keys(' '.join(digits), gap)


def fk(name, k, mid=600, rest=0, shot=None):
    """`frames all NAME` round key `k`: a shot `mid` ms after it, then `rest` ms more"""
    return ('        frames all %s\n        key %s\n        sleep %d\n        shot %s\n' % (name, k, mid, shot or name)
            + ('        sleep %d\n' % rest if rest else '') + '        frames stop\n')


def sleep(ms):
    return '        sleep %d\n' % ms


SETTINGS = '        sleep 20000\n        key lsk\n        sleep 500\n        key 9\n        sleep 600\n'
SECURITY = SETTINGS + keys('5')


def shot(name):
    return '        shot %s\n' % name


def fs(name):
    return '        frames all %s\n' % name


FS = '        frames stop\n'

RESTART = '''        key end
        sleep 600
        down end
        sleep 2000
        up end
        sleep 6000
        frames all on
        down end
        light 2000 5
        up end
        light 9000 5
        frames stop
'''


FLOWS = {
    # Phone lock On with no password yet: the list opens on On (the row not chosen); Save marks it
    # and asks for a new password: too short, a confirmation that differs, then the same twice:
    # "New password saved", "Locked", the Security list; Phone lock again opens on Off: a wrong
    # password, Cancel, then the right one: "Phone lock deactivated"
    'settings-security-phonelock': {'steps': SECURITY + shot('security') + fk('open', '1') + fk('save', 'lsk', 1000, 0, 'newpw')
                                    + typ('12') + fk('short', 'ok', 600, 2000) + shot('short-gone')
                                    + typ('1234') + fk('confirm', 'ok') + typ('5678') + fk('mismatch', 'ok', 600, 2000)
                                    + shot('mismatch-gone') + typ('1234') + keys('ok') + typ('1234')
                                    + fs('saved') + keys('ok', 600) + shot('saved') + sleep(2600) + shot('locked')
                                    + sleep(2500) + shot('locked-late') + sleep(2500) + FS + shot('after')
                                    + fk('again', '1') + fk('again-save', 'lsk') + typ('9999') + fk('wrong', 'ok', 600, 2500)
                                    + shot('wrong-gone') + fk('cancel', 'rsk', 1000) + keys('lsk') + shot('again-pw') + typ('1234')
                                    + fs('off') + keys('ok', 600) + shot('off') + sleep(2600) + shot('off-late') + sleep(2500)
                                    + FS + shot('off-gone') + keys('1') + shot('off-list') + keys('end') + shot('idle')},
}


def pw(name, digits, mid=600, rest=2000):
    """type `digits`, then OK framed as `name` with a shot `mid` ms after it and `rest` ms more"""
    return typ(digits) + fk(name, 'ok', mid, rest)


FLOWS.update({
    # SIM lock: SIM password, too short, Confirm password, a differing confirmation, then the same:
    # "Locked"; again: a wrong password, then the right one: "SIM lock deactivated"
    'settings-security-simlock': {'steps': SECURITY + fk('open', '2') + fk('save', 'lsk', 1000, 0, 'simpw')
                                  + pw('short', '12') + shot('short-gone') + pw('confirm', '1234', 600, 0)
                                  + pw('mismatch', '5678') + shot('mismatch-gone') + typ('1234') + fs('locked')
                                  + keys('ok', 600) + shot('locked') + sleep(2600) + shot('locked-late') + sleep(2500)
                                  + FS + shot('after') + fk('again', '2') + fk('again-save', 'lsk', 1000)
                                  + pw('wrong', '9999') + shot('wrong-gone') + fk('cancel', 'rsk', 1000)
                                  + keys('lsk') + typ('1234') + fs('off') + keys('ok', 600) + shot('off')
                                  + sleep(2600) + shot('off-late') + sleep(2500) + FS + shot('off-gone') + keys('2')
                                  + shot('off-list') + keys('end') + shot('idle')},

    # PIN lock On with the SIM's PIN (0000): too short, a wrong PIN, then the right one: "Locked";
    # again (opens on Off): Off with the PIN
    'settings-security-pinlock': {'steps': SECURITY + fk('open', '3') + fk('save', 'lsk', 1000, 0, 'enterpin')
                                  + pw('short', '12') + shot('short-gone') + pw('wrong', '1111') + shot('wrong-gone')
                                  + typ('0000') + fs('locked') + keys('ok', 600) + shot('locked') + sleep(2600)
                                  + shot('locked-late') + sleep(2500) + FS + shot('after') + fk('again', '3')
                                  + keys('lsk') + pw('off', '0000', 600, 0) + sleep(2600) + shot('off-late') + sleep(2500)
                                  + shot('off-gone') + keys('3') + shot('off-list') + keys('end') + shot('idle')},

    # Change PIN: "PIN check must be enabled" while PIN lock is off; PIN lock on, then Change PIN:
    # a wrong PIN, the PIN, a short new one, a differing confirmation, then "PIN changed"; the new
    # PIN asked for at the next start
    'settings-security-changepin': {'steps': SECURITY + keys('down down down down down', 300) + fk('mustbe', '6', 600, 2000)
                                    + shot('mustbe-gone') + keys('3 lsk') + typ('0000') + keys('ok', 5000)
                                    + fk('open', '6', 1000, 0, 'enterpin') + pw('short-old', '12') + shot('short-old-gone')
                                    + pw('newpin', '1111', 600, 0) + pw('short', '12') + shot('short-gone')
                                    + pw('confirm', '4321', 600, 0) + pw('short-confirm', '12') + shot('short-confirm-gone')
                                    + pw('mismatch', '5678', 600, 2500) + shot('mismatch-gone') + typ('4321') + keys('ok')
                                    + typ('4321') + fk('wrong', 'ok', 600, 2500) + shot('wrong-gone')
                                    + pw('again-new', '0000', 600, 0) + pw('again-confirm', '4321', 600, 0) + typ('4321')
                                    + fs('changed') + keys('ok', 600) + shot('changed') + sleep(2600) + shot('changed-late')
                                    + sleep(2500) + FS + shot('after') + RESTART + '''
        shot boot-pin
''' + typ('0000') + fk('boot-wrong', 'ok', 600, 2500) + typ('4321') + fk('boot-ok', 'ok', 600, 5000)
                                    + shot('boot-idle')},
})


FLOWS.update({
    # Privacy lock: the checkbox list (All ticks all), Call log and Memo ticked, Save asks for a
    # new password; then the protected apps ask for the phone password: Call log from the menu (a
    # wrong one, Cancel, the right one), again, the idle screen's Call key, Memo; Contacts and
    # Messages are not asked for
    'settings-security-privacy': {'steps': SECURITY + fk('open', '4') + fk('all', 'ok', 600, 0) + keys('ok')
                                  + shot('none') + keys('down') + keys('ok') + keys('down down down') + keys('ok')
                                  + shot('ticked') + fk('save', 'lsk', 1000, 0, 'newpw') + typ('1234') + keys('ok')
                                  + typ('1234') + fs('saved') + keys('ok', 600) + shot('saved') + sleep(2600)
                                  + shot('saved-late') + sleep(2500) + FS + shot('after') + fk('reopen', '4')
                                  + keys('end') + shot('idle') + keys('lsk') + fk('calllog', '1', 1000)
                                  + pw('wrong', '9999') + shot('wrong-gone') + fk('cancel', 'rsk', 1000)
                                  + keys('1') + typ('1234') + fk('calllog-ok', 'ok', 1000) + keys('rsk')
                                  + fk('calllog-again', '1', 1000) + keys('end') + fk('call', 'call', 1000)
                                  + typ('1234') + fk('call-ok', 'ok', 1000) + keys('end lsk') + fk('memo', '6', 1000)
                                  + typ('1234') + fk('memo-ok', 'ok', 1000) + keys('end lsk') + fk('contacts', '2', 1000)
                                  + keys('end lsk') + fk('messages', '5', 1000) + keys('end') + shot('idle-2')},

    # Change password with a password: the phone password (a wrong one first), the new one twice:
    # "Password changed"; then the new password is the one asked for
    'settings-security-password': {'steps': SECURITY + keys('5') + typ('1234') + keys('ok') + typ('1234')
                                   + keys('ok', 3000) + shot('first') + fk('open', '5', 1000) + pw('wrong', '9999')
                                   + shot('wrong-gone') + pw('new', '1234', 600, 0) + pw('short', '12') + shot('short-gone')
                                   + pw('confirm', '5678', 600, 0) + pw('mismatch', '8765') + shot('mismatch-gone')
                                   + typ('5678') + keys('ok') + typ('5678') + fs('changed') + keys('ok', 600)
                                   + shot('changed') + sleep(2600) + shot('changed-late') + sleep(2500) + FS
                                   + shot('after') + keys('1 lsk') + pw('old', '1234') + pw('newer', '5678', 600, 3000)
                                   + shot('locked') + keys('end') + shot('idle')},

    # Mobile tracker: a new password first, then the form (Off: Recipients and Sender greyed); On
    # opens them; Save with On and no recipient: "No recipient"; Save with Off: "Saved"; again,
    # the phone password first. (The Sender's text field and the Recipients editor are built in
    # leftovers_sos.py.)
    'settings-security-tracker': {'steps': SECURITY + fk('open', '7', 1000) + typ('1234') + keys('ok') + typ('1234')
                                  + fs('form') + keys('ok', 3000) + shot('form') + FS + fk('on', 'right') + fk('off', 'left')
                                  + keys('right') + fk('recipients', 'down') + fk('back-up', 'up')
                                  + fk('norecipient', 'lsk', 600, 2000) + shot('norecipient-gone') + keys('up')
                                  + fk('changed', 'left') + fk('leave', 'rsk', 1000) + fk('no', 'rsk', 1000)
                                  + fk('again', '7', 1000) + typ('1234') + fk('again-ok', 'ok', 1000) + keys('right')
                                  + fk('saved', 'lsk', 600, 0) + sleep(2000) + shot('saved-gone') + keys('end')
                                  + shot('idle')},

    # without a SIM: nine rows (Fixed dialling mode, Change PIN2); FDN, PIN lock, Change PIN,
    # Change PIN2 answer "Insert SIM card"; SIM lock and Phone lock's lists
    'settings-security-nosim': {'hle': ['--no-sim'], 'web': '&sim=0',
                                'steps': SECURITY + shot('security') + keys('up', 300) + shot('security-9')
                                + keys('up up up up', 300) + shot('security-5') + fk('fdn', '5', 600, 2000)
                                + fk('pinlock', '3', 600, 2000) + fk('changepin', '7', 600, 2000)
                                + fk('pin2', '8', 600, 2000) + fk('simlock', '2') + keys('rsk') + fk('phonelock', '1')
                                + keys('end') + shot('idle')},
})



FLOWS.update({
    # the phone lock at power-on: "Phone lock" over the logo (OK / SOS), a short and a wrong
    # password, then "Phone lock passed", the greeting and the idle screen
    'settings-security-boot': {'steps': SECURITY + keys('1 lsk') + typ('1234') + keys('ok') + typ('1234')
                               + keys('ok', 6000) + RESTART + shot('phonelock') + typ('1') + shot('typed')
                               + keys('rsk') + shot('cleared') + pw('short', '12', 600, 2500) + pw('wrong', '9999', 600, 2500)
                               + typ('1234') + fs('passed') + keys('ok', 600) + shot('passed') + 'light 6000 5\n'
                               + FS + shot('idle')},

    # with the PIN lock on as well: the PIN first, then the phone lock
    'settings-security-boot-pin': {'steps': SECURITY + keys('1 lsk') + typ('1234') + keys('ok') + typ('1234')
                                   + keys('ok', 6000) + keys('3 lsk') + typ('0000') + keys('ok', 3000) + RESTART
                                   + shot('pin') + typ('0000') + fs('pin-ok') + keys('ok', 600) + 'light 6000 5\n' + FS
                                   + shot('phonelock') + typ('1234') + fs('passed') + keys('ok', 600) + shot('passed')
                                   + 'light 6000 5\n' + FS + shot('idle')},
})


FLOWS.update({
    # Privacy lock on every app (All): where the phone password is asked for, from the idle
    # screen's keys (left Create message, right Messages, the right soft key Contacts) and the
    # menu (Contacts, Messages), and a new message card's View
    'settings-security-privacy-all': {'steps': SECURITY + keys('4 ok lsk') + typ('1234') + keys('ok') + typ('1234')
                                      + keys('ok', 6000) + keys('end') + fk('left', 'left', 1000) + keys('rsk', 1000)
                                      + shot('left-cancel') + fk('right', 'right', 1000) + keys('rsk end')
                                      + keys('lsk') + fk('menu-5', '5', 1000) + typ('1234') + fk('menu-5-ok', 'ok', 1000)
                                      + keys('end') + fk('rsk', 'rsk', 1000) + keys('rsk end') + keys('lsk')
                                      + fk('menu-2', '2', 1000) + keys('rsk end') + shot('idle')
                                      + '        sms 5550003 Privacy\n' + sleep(8000) + shot('card')
                                      + fk('card-view', 'lsk', 1000) + typ('1234') + fk('card-view-ok', 'ok', 1000)
                                      + keys('end') + shot('idle-2')},
})


APPS = SETTINGS + keys('6')
ALLCALLS = APPS + keys('1 1')
VOICE = APPS + keys('1 2')

FLOWS.update({
    # Applications > Call > All calls > Show my number: By network / Send / Hide, Save; again
    'settings-calls-shownumber': {'steps': APPS + shot('apps') + fk('call', '1') + fk('allcalls', '1')
                                  + fk('open', '1') + fk('down', 'down') + fk('save', 'lsk', 1000) + fk('again', '1')
                                  + keys('down') + keys('rsk') + shot('cancelled') + keys('end') + shot('idle')},

    # Auto reject: the checkbox Unknown, ticked; Options (Save, Create): Save; again, its options
    # (Create's reject number form is not built)
    'settings-calls-reject': {'steps': ALLCALLS + fk('open', '2') + fk('tick', 'ok') + fk('options', 'lsk')
                              + fk('save', '1', 1000) + fk('again', '2') + fk('options2', 'lsk') + keys('rsk')
                              + shot('back') + fk('untick', 'ok') + keys('rsk') + shot('allcalls') + keys('end')
                              + shot('idle')},

    # Answering mode: Anykey answer, Automatic; Options: Save, Edit (Automatic's delay), Help
    'settings-calls-answer': {'steps': ALLCALLS + fk('open', '3') + fk('tick', 'ok') + keys('down') + keys('ok')
                              + shot('both') + fk('options', 'lsk') + fk('edit', '2', 1000) + keys('down down')
                              + fk('edit-save', 'lsk', 1000) + keys('lsk') + fk('help', '3', 1000) + keys('down', 300)
                              + shot('help-2') + keys('ok') + shot('help-back') + keys('lsk') + fk('save', '1', 1000)
                              + fk('again', '3') + keys('end') + shot('idle')},

    # Call status tones (Call connect tone, Minute minder, Call end tone; Options: Save, Help) and
    # Alerts during calls
    'settings-calls-tones': {'steps': ALLCALLS + fk('open', '4') + keys('down') + fk('tick', 'ok') + fk('options', 'lsk')
                             + fk('help', '2', 1000) + keys('ok') + keys('lsk') + fk('save', '1', 1000) + fk('again', '4')
                             + keys('rsk') + fk('alerts', '5') + keys('down') + shot('alerts-2') + fk('alerts-save', 'lsk', 1000)
                             + fk('alerts-again', '5') + keys('end') + shot('idle')},

    # Voice calls > Auto redial: On / Off (opens on the row not chosen), Options: Save, Help
    'settings-calls-redial': {'steps': VOICE + shot('voice') + fk('open', '4') + fk('options', 'lsk') + fk('save', '1', 1000)
                              + fk('again', '4') + keys('lsk') + fk('help', '2', 1000) + fk('help-ok', 'ok')
                              + keys('down') + shot('down') + keys('rsk') + shot('cancelled') + keys('end') + shot('idle')},

    # Call diverting: the five rows; Always asks the network, which never answers: "Please wait"
    # until the request times out, "Not allowed", "Not available", the idle screen
    'settings-calls-divert': {'steps': VOICE + fk('divert', '1') + keys('down down down down', 300) + shot('divert-5')
                              + keys('down') + fk('always', '1', 1000) + sleep(19000) + shot('always-20') + fs('timeout')
                              + '        light 22000 10\n' + FS + shot('always-42') + keys('end') + shot('idle')},

    # Call barring: the six rows and their options (Select, Change password)
    'settings-calls-barring': {'steps': VOICE + fk('barring', '2') + keys('down down down down down', 300)
                               + shot('barring-6') + keys('down') + fk('options', 'lsk') + fk('select', '1', 1000)
                               + sleep(1000) + shot('select-2') + sleep(5000) + shot('select-7') + fs('more')
                               + sleep(30000) + FS + shot('select-37') + keys('end') + shot('idle')},

    # Call waiting
    'settings-calls-waiting': {'steps': VOICE + fk('waiting', '3', 1000) + keys('lsk', 1000) + shot('waiting-lsk')
                               + fs('more') + sleep(35000) + FS + shot('waiting-36') + keys('end') + shot('idle')},

    # Alerts during calls: On / Off, Options: Save, Help
    'settings-calls-alerts': {'steps': ALLCALLS + fk('open', '5') + fk('options', 'lsk') + fk('help', '2', 1000)
                              + fk('help-ok', 'ok') + keys('lsk') + fk('save', '1', 1000) + fk('again', '5')
                              + keys('end') + shot('idle')},

    # Fake call: hot key (On / Off), timer (5 s to 3 min)
    'settings-calls-fake': {'steps': APPS + keys('1') + fk('fake', '3') + fk('hotkey', '1') + fk('hotkey-save', 'lsk', 1000)
                            + fk('hotkey-again', '1') + keys('rsk') + fk('timer', '2') + keys('down down', 300)
                            + fk('timer-save', 'lsk', 1000) + fk('timer-again', '2') + keys('end') + shot('idle')},
})


FLOWS.update({
    # Network: Automatic / Manual (opens on the one chosen); Manual: "Scanning network...", the
    # networks found ("001 01 (GSM)"), Cancel, again, Save: "Registering...", "Registered";
    # Automatic again
    'settings-network': {'steps': SETTINGS + fk('open', '7') + keys('down') + fs('scan') + keys('lsk', 1000) + FS
                         + shot('list') + fk('cancel', 'rsk', 1000) + keys('down') + keys('lsk', 1000)
                         + fs('register') + keys('lsk', 600) + shot('registered') + sleep(2500) + FS + shot('after')
                         + fk('again', '7') + fk('up', 'up') + fs('auto') + keys('lsk', 600) + shot('auto')
                         + sleep(2500) + FS + shot('auto-later') + fk('auto-again', '7') + keys('end') + shot('idle')
                         + sleep(8000) + shot('idle-later')},

    # Memory > Memory status: Phone (contacts 0/200, messages 0/100) and SIM (contacts, FDN,
    # messages), again after an SMS arrives (stored on the SIM)
    'settings-memory-status': {'steps': SETTINGS + fk('open', '8') + fk('status', '2') + fk('phone', '1') + keys('rsk')
                               + fk('sim', '2') + fk('sim-down', 'down') + keys('end')
                               + '        sms 5550003 Memory\n' + sleep(8000) + keys('rsk')
                               + keys('lsk 9 8 2') + fk('phone-2', '1') + keys('rsk') + fk('sim-2', '2')
                               + keys('end') + shot('idle')},

    # Memory > Clear phone memory: All, Messages, Contacts; Clear with none ticked; All: a new
    # password, "Clearing will erase all data. Continue?", No; again (the phone password now), Yes
    'settings-memory-clear': {'steps': SETTINGS + keys('8') + fk('open', '1') + fk('none', 'lsk', 600, 2500)
                              + fk('all', 'ok') + fk('pw', 'lsk', 1000) + typ('1234') + keys('ok') + typ('1234')
                              + fs('saved') + keys('ok', 600) + shot('saved') + sleep(2600) + shot('question')
                              + sleep(1500) + FS + fk('no', 'rsk', 1000) + fk('again', 'lsk', 1000) + typ('1234')
                              + fk('again-q', 'ok', 1000) + fs('yes') + keys('lsk', 600) + shot('yes') + sleep(2000)
                              + shot('yes-2') + sleep(3000) + FS + shot('yes-5') + keys('end') + shot('idle')},

    # Reset: the theme set to Skyline first; Reset with Display ticked: "Reset settings?", No; Yes:
    # a new password, "Please wait", Settings in Ocean again; then All with the password
    'settings-reset': {'steps': SETTINGS + keys('2 2 down lsk', 800) + keys('rsk', 800) + fk('open', '9')
                       + keys('down down') + fk('tick', 'ok') + fk('question', 'lsk', 1000) + fk('no', 'rsk', 1000)
                       + keys('lsk') + fk('yes', 'lsk', 1000) + typ('1234') + keys('ok') + typ('1234') + fs('reset')
                       + keys('ok', 600) + shot('saved') + sleep(3100) + shot('wait') + sleep(3900) + FS
                       + shot('after') + fk('again', '9') + keys('up up up') + keys('ok') + fk('all-q', 'lsk')
                       + fk('all-pw', 'lsk', 1000) + typ('1234') + fs('all') + keys('ok', 600) + shot('all-wait')
                       + sleep(6000) + FS + shot('all-after') + keys('end') + shot('idle')},
})


def themed(downs):
    """Settings, then Display > Theme moved `downs` rows and saved, back in Settings"""
    return SETTINGS + keys('2 2 ' + 'down ' * downs + 'lsk', 800) + keys('rsk', 800)


def theme_tour():
    """the screens Settings part 2 adds, in the theme in force"""
    return (keys('5') + shot('security') + keys('1') + shot('phonelock') + keys('lsk', 1000) + shot('newpw')
            + typ('12') + fk('short', 'ok', 600, 2000) + keys('rsk rsk', 800) + keys('4 ok down') + shot('privacy')
            + keys('rsk rsk') + keys('6 1 1') + keys('3 ok') + shot('answering') + keys('lsk') + shot('answering-opts')
            + keys('rsk rsk') + shot('save-question') + keys('rsk') + shot('allcalls') + keys('rsk rsk rsk')
            + keys('7 down') + keys('lsk', 1000) + shot('networks') + keys('lsk', 600) + shot('registered')
            + sleep(2500) + keys('rsk 8 2 2') + shot('sim') + keys('rsk rsk rsk 9 down ok lsk') + shot('reset-question')
            + keys('rsk rsk') + keys('end') + shot('idle'))


FLOWS.update({
    # Settings part 2's screens in Skyline and Emerald (their text, highlights, boxes, popups)
    'settings-theme2-skyline': {'steps': themed(1) + theme_tour()},
    'settings-theme2-emerald': {'steps': themed(2) + theme_tour()},
})


def rec(name, seq, ms):
    """record the sound round the keys `seq` and `ms` ms after them"""
    return '        record start %s\n' % name + keys(seq, 300) + sleep(ms) + '        record stop\n'


FLOWS.update({
    # the sounds of Settings part 2's popups: key tones, "Password too short", "New password
    # saved", "Locked", "Wrong password", "Phone lock deactivated", "Insert SIM card"-free; the
    # network request's "Not allowed" and "Not available"
    'settings-sound-security': {'steps': SECURITY + keys('1 lsk') + rec('short', '1 2 ok', 2500)
                                + typ('1234') + keys('ok') + typ('1234') + rec('saved', 'ok', 5500)
                                + keys('1 lsk') + typ('9999') + rec('wrong', 'ok', 2500) + typ('1234')
                                + rec('off', 'ok', 2500) + keys('end')},
    'settings-sound-network': {'steps': VOICE + keys('3') + sleep(29000) + rec('timeout', '', 6000) + keys('end')},
})


FLOWS.update({
    # the same restart with no lock, the baseline of -boot, -boot-pin and -changepin's restarts
    # (the warm start's timeline: mmi/power.ts WARM)
    'settings-security-restart': {'steps': SETTINGS + RESTART + fs('idle') + '        light 6000 5\n' + FS + shot('idle')},
})


FLOWS.update({
    # Call status tones off (connect and end), then a call made and hung up by the far end: no
    # connect or end tone (the network's ringback only); Answering mode's Anykey answer on, then
    # an incoming call answered with 5
    'settings-calls-intone': {'steps': ALLCALLS + keys('4 ok down down ok lsk 1', 600) + sleep(1000)
                              + keys('3 ok lsk 1', 600) + sleep(1000) + keys('end') + typ('5550003')
                              + sleep(500) + '        record start outgoing\n' + keys('call', 6000)
                              + '        hangup\n' + sleep(3000) + '        record stop\n' + keys('end', 1500)
                              + shot('idle') + '        call 5550003\n' + sleep(2500) + shot('ringing')
                              + fk('anykey', '5', 1000) + sleep(2000) + shot('answered') + fs('end')
                              + keys('end', 1000) + shot('ended') + sleep(4000) + FS + shot('idle-2')},
})


FLOWS.update({
    # Applications > Contacts: Contacts' Management list titled "Contacts settings" (2E's screens)
    'settings-calls-contacts': {'steps': APPS + fk('contacts', '3') + keys('down') + shot('down') + fk('view', 'lsk', 1000)
                                + keys('rsk rsk') + shot('apps') + keys('end') + shot('idle')},
})


FLOWS.update({
    # Applications > Messages: Messages > Settings titled "Message settings" (2D's screens)
    'settings-calls-messages': {'steps': APPS + fk('messages', '2') + keys('down') + shot('down') + fk('text', '1', 1000)
                                + keys('rsk rsk') + shot('apps') + keys('end') + shot('idle')},
})
