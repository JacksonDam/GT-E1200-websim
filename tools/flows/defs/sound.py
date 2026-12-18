"""1G sound: key tones and DTMF, the melodies, the alerts, the call tones, the volume levels, the
vibrator. Compare with tools/flows/sound.py (onsets, pitches, levels, and the samples themselves).

The web has no Profiles, Alarms or call screens yet, so where e1200-hle gets a sound through those
screens (`hle:` steps), the web plays it through sound/index.ts (`sound` steps) at the moment the
genuine phone starts it, as measured: these flows compare the sound engine, not
the screens that will start it. Recordings start after the keys that lead there, so their key
tones stay out of them. Shots: none; the screens are other blocks' work.
"""

# Profiles > Normal > Options > Edit > Call ringtone (the list opens on Over_the_horizon); keys
# with their usual gaps, on e1200-hle only
_RINGTONES = '''
        hle: down lsk
        sleep 120
        hle: up lsk
        sleep 960
        hle: down 9
        sleep 120
        hle: up 9
        sleep 960
        hle: down 1
        sleep 120
        hle: up 1
        sleep 960
        hle: down lsk
        sleep 120
        hle: up lsk
        sleep 960
        hle: down 2
        sleep 120
        hle: up 2
        sleep 960
        hle: down down
        sleep 120
        hle: up down
        sleep 460
        hle: down ok
        sleep 120
        hle: up ok
        sleep 1560
'''

# one preview: `down` moves the cursor and the list plays the melody under it once. Its mode
# switch (E1200_DSP_DUMP of these flows) falls on the L1 block that a request 373.3-374.7 ms
# after the key gets (KEY_LAG later), for all nine melodies and the four message tones. The web
# starts it (`sound play`) so: the request 374 ms after the key (at -46: 46 ms before the
# recording starts)
MELODIES = [('tripping', 3405), ('twinkling-bell', 4326), ('basic-bell', 3840), ('basic-tone', 1946),
            ('calm-tone', 5171), ('chiming-tone', 5504), ('elegant-arrival', 1843), ('mirage-tone', 5734),
            ('over-the-horizon', 11955)]


def _preview(sid, ms):
    return '''
        hle: down down
        sleep 120
        hle: up down
        sleep 300
        record start %(sid)s
        sound play %(sid)s at -46
        sleep %(wait)d
        record stop
        sleep 500
''' % {'sid': sid, 'wait': ms + 1500}


def _keys(keys, gap=900, wake=False):
    """keys on e1200-hle only, `key` style (120 ms down, then 60 ms and `gap`); `wake`: End on the
    web at the same moments, so its light stays on too (it has no screens there)"""
    w = ('web: down end\n        ', 'web: up end\n        ') if wake else ('', '')
    return ''.join('''
        hle: down %s
        %ssleep 120
        hle: up %s
        %ssleep %d
''' % (k, w[0], k, w[1], 60 + gap) for k in keys.split())


FLOWS = {
    # key tones: the idle screen's End, digits on the idle screen and the dialler (DTMF), the main
    # menu and the Settings list (the 1046 Hz beep), the keypad lock (no tone while locked or
    # waking); every key 120 ms, as e1200-hle's `key`
    # keys pressed quickly: digits 100 and 220 ms apart, presses that overlap, list moves 100 ms
    # apart (how the tones of keys that come faster than a tone lasts are spaced or dropped:
    # sound/index.ts keyRequest)
    'sound-keys-fast': {'steps': '''
        sleep 16000
        record start fast
        key 1 40
        key 2 40
        key 3 40
        key 4 40
        key 5 40
        key 6 40
        key 7 40
        key 8 40
        sleep 1500
        key end
        sleep 1500
        key 1 60
        sleep 100
        key 2 60
        sleep 100
        key 3 60
        sleep 100
        key 4 60
        sleep 100
        key 5 60
        sleep 100
        key 6 60
        sleep 100
        sleep 1400
        key end
        sleep 1500
        down 1
        sleep 50
        down 2
        sleep 50
        up 1
        sleep 50
        down 3
        sleep 50
        up 2
        sleep 50
        down 4
        sleep 50
        up 3
        sleep 50
        up 4
        sleep 1500
        key end
        sleep 1500
        key lsk
        sleep 900
        key down 40
        key down 40
        key down 40
        key down 40
        key down 40
        key down 40
        sleep 1500
        key end
        sleep 1000
        record stop
    '''},

    # key tones replaced while they wait, presses that overlap (the screen: one key at a time), fast
    # moves in the main menu and the Settings list (sound/index.ts keyRequest)
    'sound-keys-slot': {'steps': '''
        sleep 16000
        record start slot
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 130
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 140
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 150
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 160
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 170
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 180
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 190
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 200
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 110
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 40
        up 1
        sleep 110
        down 2
        sleep 40
        up 2
        sleep 120
        down 9
        sleep 40
        up 9
        sleep 1400
        key end
        sleep 1400
        record stop
        down 5
        sleep 40
        up 5
        sleep 1400
        key end
        sleep 1400
        down 1
        sleep 50
        down 2
        sleep 50
        up 1
        sleep 50
        down 3
        sleep 50
        up 2
        sleep 50
        down 4
        sleep 50
        up 3
        sleep 50
        up 4
        sleep 600
        shot rolled
        key end
        sleep 1400
        record start menu
        key lsk
        sleep 900
        frames start menu
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        sleep 1200
        frames stop
        shot menu
        key end
        sleep 1000
        key lsk
        sleep 500
        key down
        sleep 300
        key right
        sleep 300
        key ok
        sleep 900
        frames start list
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        down down
        sleep 40
        up down
        sleep 60
        sleep 1200
        frames stop
        shot list
        key end
        sleep 1000
        record stop
    '''},

    # a second key's tone at many times after a first's, and beeps against DTMF in the dialler
    # (sound/index.ts keyRequest)
    'sound-keys-sweep': {'steps': '''
        sleep 16000
        record start sweep
        down 1
        sleep 40
        up 1
        sleep 20
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 60
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 75
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 85
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 100
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 120
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 160
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 240
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 280
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 300
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 310
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 320
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 340
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 360
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 380
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 400
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        down 1
        sleep 40
        up 1
        sleep 440
        down 2
        sleep 40
        up 2
        sleep 1260
        key end
        sleep 1200
        record stop
        key 1
        sleep 1500
        record start mix
        down 2
        sleep 40
        up 2
        sleep 160
        down rsk
        sleep 40
        up rsk
        sleep 1500
        down rsk
        sleep 40
        up rsk
        sleep 160
        down 3
        sleep 40
        up 3
        sleep 1500
        down left
        sleep 40
        up left
        sleep 160
        down left
        sleep 40
        up left
        sleep 1500
        record stop
    '''},

    'sound-keys': {'steps': '''
        sleep 16000
        record start keys
        key end
        sleep 400
        key end
        sleep 333
        key 1
        sleep 400
        key 2
        sleep 400
        key 3
        sleep 400
        key 4
        sleep 400
        key 5
        sleep 400
        key 6
        sleep 400
        key 7
        sleep 400
        key 8
        sleep 400
        key 9
        sleep 400
        key 0
        sleep 400
        key hash
        sleep 400
        key end
        sleep 600
        key star
        sleep 400
        key end
        sleep 600
        key 5
        sleep 150
        key 5
        sleep 150
        key 5
        sleep 700
        key end
        sleep 600
        key lsk
        sleep 500
        key down
        sleep 300
        key right
        sleep 300
        key ok
        sleep 600
        key down
        sleep 320
        key down
        sleep 290
        key up
        sleep 410
        key rsk
        sleep 600
        key rsk
        sleep 600
        key end
        sleep 800
        record stop
    '''},

    # the keypad lock: `*` held (DTMF at the press, none at the lock), keys while locked (none),
    # `*` held again (none), then a key that wakes the panel after it sleeps (none)
    'sound-keylock': {'steps': '''
        sleep 16000
        record start lock
        down star
        sleep 1500
        up star
        sleep 3060
        key 5
        sleep 1000
        key down
        sleep 3000
        down star
        sleep 1500
        up star
        sleep 3060
        key end
        sleep 1000
        record stop
        sleep 16000
        record start wake
        key 5
        sleep 1500
        record stop
    '''},

    # the nine melodies, each previewed in the Call ringtone list once (the list opens on
    # Over_the_horizon, so they come in the list's order after it)
    'sound-melodies': {'steps': 'sleep 16000\n' + _RINGTONES + ''.join(_preview(sid, ms) for sid, ms in MELODIES)},

    # Message tone 2, 3, 4 and 1, previewed in Profiles > Normal > Edit > Message alert tone, as
    # the melodies; then the popups' sounds: Saved (Display > Wallpaper > Save, in place of the
    # key's tone) and Nothing selected (Settings > Reset > Reset with nothing ticked)
    'sound-alerts': {'steps': 'sleep 16000\n' + _RINGTONES + '''
        hle: down rsk
        sleep 120
        hle: up rsk
        sleep 960
        hle: down down
        sleep 120
        hle: up down
        sleep 460
        hle: down down
        sleep 120
        hle: up down
        sleep 460
        hle: down ok
        sleep 120
        hle: up ok
        sleep 1560
''' + ''.join(_preview(sid, ms) for sid, ms in [('msg2', 3123), ('msg3', 1997), ('msg4', 2534), ('msg1', 2202)]) + '''
        hle: down end
        sleep 120
        hle: up end
        sleep 1560
''' + _keys('lsk 9 2 1') + '''
        record start saved
        hle: down lsk
        sound play info lag 12.4
        sleep 120
        hle: up lsk
        sleep 2000
        record stop
''' + _keys('end end') + _keys('lsk 9 9') + '''
        record start nothing
        hle: down lsk
        sound play error lag 12.4
        sleep 120
        hle: up lsk
        sleep 2000
        record stop
'''},

    # the alarm: alarm 1 set to 10:09 (one minute after power-on), End now and then to keep the
    # light on, ringing in a loop until Confirm. Measured on e1200-hle (E1200_DSP_DUMP): the mode
    # switch 1315.39 ms after the minute, each pass restarting 12 ticks after its last frame, the
    # stop (its mute frame at the DSP's next tick) 213.8-220.2 ms after Confirm
    'sound-alarm': {'steps': 'sleep 16000\n' + _keys('lsk 8 ok') + _keys('right down', 440) + _keys('1 0 0 9', 90)
                    + _keys('lsk', 2440) + _keys('end end end end end', 7000) + '''
        sleep 420
        record start alarm
        sound play alarm loop start 815.39
        sleep 8000
        hle: down lsk
        sound stop start 219
        sleep 120
        hle: up lsk
        sleep 2000
        record stop
'''},

    # calls: an outgoing call (the network's ringback from its ALERTING, the connect tone 64 ms
    # later, answered after 3 s; the far end hangs up: the end tone 145 ms later), a call to a busy
    # number (the busy tone, the connect tone 60 ms later; End: the end tone 55 ms after the key),
    # an incoming call (the ringtone in a loop from 1374.6 ms after the network's call, its first
    # silent frame 88-95 ms after Call; End: the end tone 55 ms after the key). The times are the
    # firmware's on e1200-hle (E1200_DSP_DUMP and its network log), for wave 2's call screens. The
    # incoming call is the call screens' own on the web since 2B (apps/calls: the keys on both
    # sides); the calls made still play through `sound` (the web has no dialler: calls-sound
    # makes them with the call screens).
    'sound-calls': {'steps': 'sleep 16000\n' + _keys('5 5 5 0 0 0 3', 150) + '''
        sleep 1000
        record start outgoing
        hle: down call
        sound network ringback start 1145.430865
        sound play connect start 1209.43
        sound network off start 4145
        sleep 120
        hle: up call
        sleep 6000
        hangup
        sound play callend start 145.43
        sleep 3000
        record stop
        busy on
''' + _keys('end', 1500) + _keys('5 5 5 0 0 0 6', 150) + '''
        sleep 1000
        record start busy
        hle: down call
        sound network busy start 1176.95
        sound play connect start 1237.03
        sleep 120
        hle: up call
        sleep 4000
        hle: down end
        sound network off start 48
        sound play callend start 54.63
        sleep 120
        hle: up end
        sleep 3000
        record stop
        busy off
        sleep 1000
        record start incoming
        call 5550004
        sleep 16000
        down call
        sleep 120
        up call
        sleep 3000
        down end
        sleep 120
        up end
        sleep 3000
        record stop
'''},

    # volume levels: the Volume screen. Its Call alert slider previews the ringtone from the first
    # move (the short path: 15.35 ms) and keeps playing it at every level (e1200-hle applies no
    # level to melodies) until the slider is left (stopped 74.6-81.0 ms after the key);
    # its Keypad tone slider from 2 down to 0 and up to 7, each move sounding "1" at the new level
    # (0 silent); then Keypad tone 5 saved and keys on the idle screen at that level
    'sound-volume': {'steps': 'sleep 16000\n' + _keys('lsk 9 1 lsk 2', 900, True) + _keys('down down down down down', 300, True)
                     + _keys('ok', 1500, True) + '''
        record start call-alert
        hle: down left
        sound play over-the-horizon fast
        sleep 120
        hle: up left
        sleep 2500
        hle: down left
        sleep 120
        hle: up left
        sleep 2500
        hle: down down
        sound stop start 78
        sleep 120
        hle: up down
        sleep 1000
        record stop
''' + _keys('down', 400, True) + '''
        record start keypad
''' + ''.join('''
        hle: down %s
        sound sample %d
        sleep 120
        hle: up %s
        sleep 700
''' % (k, lvl, k) for k, lvl in [('left', 1), ('left', 0), ('right', 1), ('right', 2), ('right', 3), ('right', 4),
                                    ('right', 5), ('right', 6), ('right', 7)]) + '''
        record stop
''' + _keys('left left', 300, True) + _keys('lsk', 2500, True) + _keys('end', 1500, True) + '''
        sound set keypad 5
        record start level5
        key 5
        sleep 500
        key 0
        sleep 500
        key end
        sleep 800
        record stop
'''},

    # the vibrator: 1 s with the logo at power-on; `#` held on the idle screen: Silent (a buzz
    # 174 ms after the long press, 517 ms long; apps/idle/profile.ts). Sampled every 10 ms (e1200-hle's times move by a
    # few ms with dense polling, as for the light)
    'sound-vibration': {'steps': '''
        vib 6000 10
        sleep 10000
        down hash
        sleep 1500
        up hash
        vib 2000 10
'''},

    # `#` held on the idle screen: its DTMF, then Silent (the buzz; no tone), `#` held again: Normal
    # (its sound, quickly: KEY_LAG - 116 after the long press; no key tone in Silent), played by
    # wave 2A's apps/idle/profile.ts (no more web-only stand-ins); the charger
    # plugged in and out (two tones each way: the phone model plays them, app/src/mmi/power.ts)
    'sound-profiles': {'steps': '''
        sleep 16000
        record start profiles
        down hash
        sleep 1500
        up hash
        sleep 2000
        down hash
        sleep 1500
        up hash
        sleep 1500
        record stop
        record start charger
        charger on
        sleep 1500
        charger off
        sleep 1500
        record stop
'''},

    # the Volume screen itself on both sides (Settings > Profiles > Options > Edit > Volume): the
    # Call alert slider's preview (left twice, then down: stopped), the Keypad tone slider from 2
    # down to 0 and up to 3, Cancel
    'sound-volume-screen': {'steps': '''
        sleep 16000
        key lsk
        sleep 900
        key 9
        sleep 900
        key 1
        sleep 900
        key lsk
        sleep 900
        key 2
        sleep 900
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
        key ok
        sleep 1500
        shot volume
        record start call-alert
        key left
        sleep 2500
        key left
        sleep 2500
        key down
        sleep 1000
        record stop
        shot message
        key down
        sleep 400
        shot keypad
        record start keypad
        key left
        sleep 700
        key left
        sleep 700
        key right
        sleep 700
        key right
        sleep 700
        key right
        sleep 700
        record stop
        shot keypad-3
        key rsk
        sleep 1000
        shot editor
    '''},
}
