"""Super Jewel Quest (menu 4): its splash, menus, a level played, pausing, the end of a level,
game over, the help page, End's "Exit?" and its sounds.

Every flow opens the game from the main menu with the digit 4 at 17 s (the idle screen is up at
15.24 s). The phone's random seed starts from the firmware's own value at power-on, so every
board here is the same on every run, on both sides.
"""

import os

HERE = os.path.dirname(os.path.abspath(__file__))


def plan(name):
    """moves planned by tools/flows/game_plan.py (tools/flows/defs/game/NAME.txt)"""
    p = os.path.join(HERE, 'game', name + '.txt')
    if os.environ.get('GAME_NOPLAN'):   # the planner runs a flow without its plan
        return ''
    return open(p).read() if os.path.exists(p) else ''


OPEN = '''
    sleep 16000
    key lsk
    sleep 1000
'''

NEW_GAME = OPEN + '''
    key 4
    sleep 4000
    key ok
'''

# the sound off first (OPTION, SOUND ON -> OFF, MAIN MENU): the synthesiser's work for the game's
# sounds delays its ticks by amounts the web does not model, so the flows that
# compare pictures over minutes play quietly; the sound flows cover the sounds
QUIET_GAME = OPEN + '''
    key 4
    sleep 300
    key ok
    sleep 400
    key down
    key ok
    sleep 400
    key ok
    sleep 400
    key down
    key ok
    sleep 400
    key up
    key ok
'''

FLOWS = {
    # the splash (the title for 50 ticks, the title music), the menu with its arrows moving
    'game-splash': {'steps': OPEN + '''
        frames all open
        key 4
        sleep 300
        shot title
        sleep 3300
        shot menu
        sleep 1000
        frames stop
        shot menu-later
    '''},

    # the menu: up and down round its four rows (no save yet), OPTION (sound off and on, MAIN
    # MENU), HELP (the controls page, Back), EXIT GAME's question (NO: the title again, as the
    # firmware passes the key on; YES: the phone's menu), Back on the menu (the title)
    'game-menus': {'steps': OPEN + '''
        key 4
        sleep 300
        key ok
        sleep 400
        shot menu
        key down
        sleep 300
        shot option
        key down
        key down
        sleep 300
        shot exit-row
        key down
        sleep 300
        shot wrapped
        key up
        sleep 300
        shot up-wrapped
        key up
        key up
        sleep 300
        shot option-row
        frames all option
        key ok
        sleep 500
        shot options
        key ok
        sleep 400
        shot sound-off
        key ok
        sleep 400
        shot sound-on
        key down
        sleep 300
        shot main-menu-row
        key up
        sleep 300
        shot sound-row
        key up
        sleep 300
        shot up-wrap
        key ok
        sleep 400
        frames stop
        shot back-menu
        key down
        sleep 300
        shot help-row
        frames all help
        key ok
        sleep 500
        shot controls
        key 5
        sleep 300
        shot controls-5
        key rsk
        sleep 400
        frames stop
        shot controls-back
        key down
        sleep 300
        shot exit-row-2
        frames all exit
        key ok
        sleep 500
        shot exit-question
        key 5
        sleep 300
        shot exit-5
        key rsk
        sleep 400
        shot exit-no
        sleep 3500
        shot title-again
        key rsk
        sleep 300
        shot menu-back-title
        sleep 3500
        frames stop
        shot menu-again
        key ok
        sleep 400
        shot exit-question-2
        key lsk
        sleep 1000
        shot left-game
    '''},

    # the pause panel: it opens, its rows round and round, SOUND, RESTART GAME's and MAIN MENU's
    # questions (No), RESUME GAME; then RESTART GAME (Yes: the level again), MAIN MENU (Yes)
    'game-pause': {'steps': QUIET_GAME + '''
        sleep 4500
        frames all open
        key rsk
        sleep 150
        shot opening
        sleep 450
        frames stop
        shot paused
        key down
        sleep 300
        shot sound-row
        key ok
        sleep 300
        shot sound-on
        key ok
        sleep 300
        shot sound-off
        key down
        key down
        key down
        sleep 300
        shot wrapped
        key up
        sleep 300
        shot up-wrapped
        key up
        sleep 300
        shot restart-row
        key ok
        sleep 300
        shot restart-question
        key 5
        sleep 300
        shot restart-5
        key rsk
        sleep 300
        shot restart-no
        key down
        key ok
        sleep 300
        shot quit-question
        key rsk
        sleep 300
        shot quit-no
        key up
        key up
        key up
        sleep 300
        shot resume-row
        frames all resume
        key ok
        sleep 450
        frames stop
        shot resumed
        key lsk
        sleep 600
        shot paused-lsk
        key up
        key up
        sleep 300
        key ok
        sleep 300
        key ok
        sleep 300
        shot restarting
        sleep 2000
        shot restarted
        sleep 2000
        key rsk
        sleep 600
        key up
        key ok
        sleep 300
        key lsk
        sleep 600
        shot menu
    '''},

    # left alone: the hint (a possible move's jewel flashes) after 80 ticks without a move; the
    # hammer (key 7: the cursor becomes a hammer, 7 again: the hand), then a hammer on a jewel
    'game-hint-hammer': {'steps': QUIET_GAME + '''
        sleep 4500
        shot board
        sleep 5000
        frames all hint
        sleep 1500
        frames stop
        shot hint
        key 7
        sleep 300
        shot hammer
        key 7
        sleep 300
        shot hand
        key 7
        sleep 300
        key right
        key ok
        sleep 200
        shot hit
        frames all hammer
        sleep 1500
        frames stop
        shot after-hit
        key 7
        key down
        key ok
        sleep 1500
        shot second-hit
    '''},

    # the time running out (a pixel of the bar every 140 ticks): -= GAME OVER =- / RETRY? with YES
    # and NO; YES: the level again; then the time runs out again, NO: the game's menu
    'game-over': {'steps': QUIET_GAME + '''
        sleep 4500
        shot full
        sleep 60000
        shot minute
        sleep 300000
        shot almost
        frames all over
        sleep 12000
        frames stop
        shot game-over
        key 5
        sleep 300
        shot over-5
        key ok
        sleep 1000
        shot retried
        sleep 3500
        shot again
        sleep 376000
        shot over-again
        key rsk
        sleep 1000
        shot menu
    '''},

    # End: the phone's own "Exit?" over the game (it stops), No (the game goes on), End and Yes
    # (the phone's menu); End over the game's own menu too
    'game-end': {'steps': QUIET_GAME + '''
        sleep 4500
        frames all exit
        key end
        sleep 500
        shot exit
        sleep 4000
        shot exit-later
        key rsk
        sleep 300
        frames stop
        shot no
        key end
        sleep 500
        key lsk
        sleep 1000
        shot yes
        key ok
        sleep 400
        key ok
        sleep 400
        shot game-menu
        key end
        sleep 500
        shot menu-exit
        key rsk
        sleep 400
        shot menu-no
    '''},

    # the sounds: the title music from the game's opening; then a new game: the rows coming in,
    # a jewel picked, a match and the board settling (tools/fw/sounds.py capture-game)
    'game-sound-title': {'steps': OPEN + '''
        record start title
        key 4
        sleep 5000
        record stop
    '''},
    'game-sound-play': {'steps': NEW_GAME + '''
        record start intro
        sleep 4500
        record stop
        record start move
''' + '\n'.join(plan('level1').split('shot turn01')[0].split('\n')) + '''
        record stop
    '''},
    # a level's end (its fanfare) with the sound on: level 1 by the planner's moves
    'game-sound-clear': {'steps': NEW_GAME + '''
        sleep 4500
''' + '\n'.join(l for l in plan('level1').split('\n') if not l.strip().startswith('shot')) + '''
        record start clear
        sleep 4000
        record stop
    '''},
    # a hammer, and the time running out
    'game-sound-hammer': {'steps': NEW_GAME + '''
        sleep 4500
        key 7
        record start hammer
        key ok
        sleep 1500
        record stop
        sleep 368000
        record start time-up
        sleep 6000
        record stop
    '''},

    # level 1 played to its end by the planner's moves
    'game-level1': {'steps': QUIET_GAME + '''
        sleep 4500
''' + plan('level1') + '''
        shot cleared
        frames all clear
        sleep 600
        shot clear-banner
        sleep 3000
        frames stop
        shot press-ok
        frames all level2
        key ok
        sleep 400
        shot closing
        sleep 1200
        shot level2-rows
        sleep 1500
        frames stop
        shot level2-start
        sleep 2000
        shot level2
        key rsk
        sleep 600
        key up
        sleep 300
        key ok
        sleep 400
        shot quit-question
        key lsk
        sleep 600
        shot menu-continue
        key ok
        sleep 400
        shot overwrite
        key rsk
        sleep 400
        shot overwrite-no
        key down
        sleep 300
        shot continue-row
        key ok
        sleep 3500
        shot continued
    '''},



}

# The timing fit's material (tools/flows/game_timing.py): the menus, a level and its end, the
# pause panel and a hammer, with the sound off (the synthesiser's work then does not mix in) and
# on. Not compared as flows.
TRAIN = OPEN + '''
    key 4
    sleep 300
    key ok
    sleep 400
    key down
    key ok
    sleep 1000
    key ok
    sleep 1000
    %s
    key down
    key ok
    sleep 1000
    key down
    key ok
    sleep 2000
    key rsk
    sleep 1000
    key down
    key ok
    sleep 1000
    key rsk
    sleep 4000
    key up
    key up
    key up
    key ok
    sleep 4500
''' + plan('level1') + '''
    sleep 4000
    key ok
    sleep 5000
    key rsk
    sleep 1500
    key down
    key down
    sleep 500
    key ok
    sleep 1000
    key rsk
    sleep 1000
    key down
    key ok
    sleep 1000
    key rsk
    sleep 1000
    key up
    key up
    key up
    key ok
    sleep 1500
    key 7
    sleep 500
    key ok
    sleep 3000
    sleep 7000
    key 6
    key 6
    key 2
    key 2
    key 4
    key 8
    sleep 1000
'''
TRAINING = {
    'game-train-quiet': {'steps': TRAIN % ''},
    'game-train-sound': {'steps': TRAIN % 'key ok\n    sleep 1000'},
}
if os.environ.get('GAME_TRAIN'):
    FLOWS.update(TRAINING)
