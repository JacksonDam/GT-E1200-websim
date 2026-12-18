"""2G Memo: the list, create, view, edit, delete, Save and the "Save?" answers, the memory limits.

Every flow boots (the idle screen at 15.24 s) and opens the main menu's Memo (6): an empty list.
Memos are typed with T9 (the editor's default: T9 Ab in English): 4663 "Good", 843 "The", 228
"Act". k() is a key, the time after it and a shot; F() wraps steps in a `frames all` record.
"""

MENU = '''
        sleep 20000
        key lsk
        sleep 600
'''
MEMO = MENU + '''
        key 6              # Memo: the empty list
        sleep 900
'''


def flow(steps, pre=MEMO, **kw):
    d = {'steps': pre + steps}
    d.update(kw)
    return d


def k(key, wait, name=None):
    return '        key %s\n        sleep %d\n' % (key, wait) + ('        shot %s\n' % name if name else '')


def F(name, steps):
    return '        frames all %s\n' % name + steps + '        frames stop\n'


def typ(keys, gap=200):
    return ''.join(k(c, gap) for c in keys.split())


def create(keys, first=False, save='ok'):
    """Create (the empty list's left soft key, else Options > 2), type, OK: "Saved", the list"""
    return (k('lsk', 900) if first else k('lsk', 600) + k('2', 900)) + typ(keys) + k('ok' if save == 'ok' else save, 2800)


THREE = create('4 6 6 3', True) + create('8 4 3') + create('2 2 8')


FLOWS = {
    # Create from the empty list, OK saves ("Saved", then the list: newest first, an icon and the
    # text); moving in the list and round; View (OK) and its arrows between memos; Back and End
    'memo-list': flow(k('lsk', 900) + typ('4 6 6 3') + F('save', k('ok', 600, 'saved') + k('down', 2200, 'list1'))
        + create('8 4 3') + create('2 2 8') + '        shot list3\n' + F('move', k('down', 400, 'down')) + k('down', 400, 'down2')
        + k('down', 400, 'wrap') + k('up', 400, 'up') + k('3', 400, 'digit') + k('left', 400, 'left') + F('view', k('ok', 900, 'view'))
        + F('next', k('right', 600, 'next')) + k('right', 600, 'next2') + k('right', 600, 'next3') + k('left', 600, 'prev')
        + k('down', 600, 'view-down') + F('back', k('rsk', 900, 'back')) + k('lsk', 900, 'options') + k('1', 900, 'view-opt')
        + k('end', 900, 'end') + k('lsk', 600) + F('reopen', k('6', 900, 'reopen'))),

    # the list's Options: View, Create, Delete, Delete multiple (a submenu: Multiple, All, over
    # the options); the view's Options: Edit, Delete
    'memo-options': flow(THREE + F('options', k('lsk', 600, 'options')) + k('down', 400, 'd1') + k('down', 400, 'd2')
        + k('down', 400, 'd3') + F('sub', k('right', 600, 'sub')) + k('down', 400, 'sub-d') + F('sub-back', k('left', 600, 'sub-left'))
        + k('ok', 600, 'sub-ok') + k('rsk', 600, 'sub-back') + k('down', 400, 'wrap') + k('rsk', 600, 'closed')
        + k('ok', 900) + F('view-options', k('lsk', 600, 'view-options')) + k('down', 400, 'view-d1') + k('rsk', 600, 'view-closed')
        + k('lsk', 600) + k('end', 900, 'end')),

    # Delete from the list's Options and from the view's: "Deleted" at once (no question), then
    # the list; the last one: "Empty"
    'memo-delete': flow(THREE + k('down', 400) + k('lsk', 600) + F('delete', k('3', 600, 'deleted') + '        sleep 2400\n        shot list\n')
        + k('ok', 900, 'view') + k('lsk', 600) + F('view-delete', k('2', 600, 'view-deleted') + k('down', 2000, 'list2'))
        + k('lsk', 600) + k('3', 2800, 'empty') + k('lsk', 900, 'create')),

    # Delete multiple: Multiple, a checkbox list with All; Delete with nothing ticked ("Nothing
    # selected"), some ticked ("Delete?"), every one ("Delete all?"); All in the submenu
    # ("Delete all?" over the options); a key closes "Nothing selected" and does nothing else
    'memo-multi': flow(THREE + create('4 6 6 3') + k('lsk', 600) + k('4', 600) + F('multi', k('1', 900, 'multi'))
        + F('none', k('lsk', 600, 'none') + '        sleep 2400\n        shot none-gone\n') + k('down', 400) + F('tick', k('ok', 400, 'tick'))
        + k('down', 400) + k('ok', 400, 'tick2') + F('delete-q', k('lsk', 600, 'delete-q')) + k('rsk', 600, 'delete-no')
        + k('up', 400) + k('up', 400) + k('up', 400, 'wrap') + k('ok', 400, 'tick-all') + k('ok', 400, 'untick-all')
        + k('ok', 400) + k('lsk', 600, 'delete-all-q') + k('rsk', 600, 'delete-all-no') + k('ok', 400) + k('down', 400) + k('ok', 400)
        + k('down', 400) + k('ok', 400, 'two') + F('delete', k('lsk', 600) + k('lsk', 600, 'deleted') + k('down', 2000, 'list'))
        + k('lsk', 600) + k('4', 600) + F('all', k('2', 600, 'all-q')) + F('all-no', k('rsk', 600, 'all-no')) + k('lsk', 600) + k('4', 600)
        + k('2', 600) + F('all-yes', k('lsk', 600, 'all-deleted') + k('down', 2000, 'empty')) + k('rsk', 900, 'back')),

    # a checkbox list longer than five rows: ten memos, Cancel
    'memo-multi-long': flow(create('2', True) + ''.join(create('2') for _ in range(6)) + k('lsk', 600) + k('4', 600) + k('1', 900, 'multi')
        + k('up', 400, 'up') + k('ok', 400, 'tick') + k('down', 400, 'down') + k('down', 400, 'down2') + k('ok', 400, 'all')
        + F('cancel', k('rsk', 900, 'cancel')) + k('lsk', 600) + k('4', 600) + k('1', 900, 'multi-again')),

    # editing: View > Edit opens the editor on the memo (the cursor at the end); OK saves it, puts
    # it first and returns to the list ("Saved" left to time out); Exit unchanged returns to the
    # view at once; changed, "Save?" and No returns to the view; Back on an emptied memo; End
    # unchanged and changed; a letter typed and cleared again
    'memo-edit': flow(THREE + k('down', 400) + k('ok', 900) + k('lsk', 600) + F('edit', k('1', 900, 'edit')) + k('rsk', 400, 'clear')
        + typ('8 4') + k('right', 600, 'typed') + F('save', k('ok', 600, 'saved') + '        sleep 2500\n        shot list\n')
        + k('ok', 900, 'view') + k('lsk', 600) + k('1', 900) + k('lsk', 600) + F('exit-same', k('3', 900, 'exit-same'))
        + k('lsk', 600) + k('1', 900) + typ('2') + k('lsk', 600) + k('3', 900, 'exit-q') + F('exit-no', k('rsk', 900, 'exit-no'))
        + k('lsk', 600) + k('1', 900) + k('rsk', 300) + k('rsk', 300) + k('rsk', 300) + k('rsk', 600, 'emptied')
        + F('back', k('rsk', 900, 'back')) + k('ok', 900, 'back-ok') + k('lsk', 600) + k('1', 900) + F('end-same', k('end', 900, 'end-same'))
        + k('lsk', 600) + k('6', 900, 'reopened') + k('ok', 900) + k('lsk', 600) + k('1', 900) + typ('2') + k('end', 900, 'end-q')
        + k('rsk', 900, 'end-no') + k('lsk', 600) + k('6', 900) + k('ok', 900) + k('lsk', 600) + k('1', 900) + typ('2') + k('rsk', 600, 'undone')
        + k('lsk', 600) + k('3', 900, 'undone-exit')),

    # the editor's ways out: OK and Save on nothing ("Unable to save. Message empty"); Options >
    # Exit (nothing typed: the list; typed: "Save?" Yes / No); End ("Save?": the idle screen
    # either way, saved or not)
    'memo-save': flow(k('lsk', 900) + F('empty', k('ok', 600, 'empty-ok') + '        sleep 2400\n        shot empty-gone\n') + k('ok', 600) + F('empty-key', k('down', 600, 'empty-key'))
        + k('lsk', 600, 'options') + F('empty-save', k('1', 600, 'empty-save')) + k('down', 2000) + k('lsk', 600)
        + F('exit', k('3', 900, 'exit-empty')) + k('lsk', 900) + typ('4 6 6 3') + k('lsk', 600) + k('3', 600, 'exit-q')
        + F('exit-yes', k('lsk', 600, 'exit-yes') + k('down', 2200, 'list')) + k('lsk', 600) + k('2', 900) + typ('8 4 3')
        + k('lsk', 600) + k('3', 600) + F('exit-no', k('rsk', 900, 'exit-no')) + k('lsk', 600) + k('2', 900) + typ('2 2 8')
        + k('lsk', 600) + F('options-save', k('1', 600, 'options-save') + k('down', 2200, 'list2')) + k('lsk', 600) + k('2', 900)
        + typ('2 2 8') + F('end', k('end', 600, 'end-q')) + F('end-yes', k('lsk', 600, 'end-yes') + k('end', 2200, 'idle'))
        + k('lsk', 600) + k('6', 900, 'list3') + k('lsk', 600) + k('2', 900) + typ('8 4 3') + k('end', 600) + F('end-no', k('rsk', 900, 'end-no'))
        + k('lsk', 600) + k('6', 900, 'list4') + k('lsk', 600) + k('2', 900) + F('end-empty', k('end', 900, 'end-empty'))),

    # the memory: ten memos; the eleventh: "Memo list full. Delete some items" (Delete / Back);
    # Delete opens Multiple; the scrolling list
    'memo-full': flow(create('2', True) + ''.join(create('2') for _ in range(9)) + '        shot list10\n'
        + k('up', 400, 'up') + k('up', 400, 'up2') + k('lsk', 600) + F('full', k('2', 900, 'full')) + '        sleep 3000\n        shot full-3s\n'
        + F('full-back', k('rsk', 900, 'full-back')) + k('lsk', 600) + k('2', 900) + F('full-delete', k('lsk', 900, 'multi'))
        + k('up', 400, 'multi-up') + k('ok', 400) + k('lsk', 600) + k('lsk', 600) + k('down', 2000, 'nine') + k('lsk', 600)
        + k('2', 900, 'create')),

    # long memos (T9 off: multi-tap): 70 characters over several lines, and new lines: the list
    # cuts the row's text, the view wraps it and scrolls
    'memo-long': flow(k('lsk', 900) + '        key hash 1500\n        sleep 800\n' + typ(' '.join(['2', '3'] * 17 + ['0'] + ['4', '5'] * 17 + ['6']), 100)
        + '        sleep 900\n        shot typed\n' + F('save', k('ok', 2800, 'list')) + '        sleep 2000\n        shot list-3s\n'
        + F('marquee', '        sleep 2500\n') + F('view', k('ok', 900, 'view')) + F('scroll', k('down', 400, 'down'))
        + k('down', 400, 'down2') + k('down', 400, 'down3') + k('down', 400, 'down4') + k('up', 400, 'up') + k('rsk', 900)
        + k('lsk', 600) + k('2', 900) + '        key hash 1500\n        sleep 800\n' + typ('2 0 0 0 3 0 0 0 4', 100) + '        sleep 900\n        shot newlines\n'
        + k('ok', 2800, 'list2') + k('ok', 900, 'view2') + k('down', 400, 'view2-down')),
}
