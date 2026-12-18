import { str } from '../../gfx/res';
import { ListScreen, type Row } from '../../mmi/screens/list';
import { phone } from '../../mmi/phone';
import { stores, type Box } from '../../model/stores';
import { network } from '../../model/network';
import { BOXES, BOX_TITLE } from './common';
import { BoxesScreen } from './boxes';
import { MessageViewer } from './viewer';
import { ReportPage } from './report';
import { entry } from '../entry';
import { after } from '../../system/clock';
import { Composer, createMessage } from './compose';
import { msgSettings } from './store';
import { broadcastMenu, connectVoiceServer, settingsMenu } from './settings';
import { registerShortcut } from '../settings/phone';
import { templatesList } from './templates';

/**
 * The Messages list (main menu 5; refs/hle/lists-counts, msg-inbox/01-messages): Create
 * message, Inbox "[unread/all]", Sentbox, Outbox and Drafts "[n]" (right-aligned), Templates,
 * Settings, Broadcast messages. One list for the session: it opens where it was left. The counts
 * are the store's whenever it is drawn.
 */
let list: ListScreen | null = null;

function counts(): Row[] {
  const n = (b: Box) => stores.messages(b).length;
  const unread = stores.messages('inbox').filter((m) => m.status === 'unread').length;
  return [
    { text: str(170) },
    { text: str(BOX_TITLE.inbox), count: `[${unread}/${n('inbox')}]` },
    { text: str(BOX_TITLE.sentbox), count: `[${n('sentbox')}]` },
    { text: str(BOX_TITLE.outbox), count: `[${n('outbox')}]` },
    { text: str(BOX_TITLE.drafts), count: `[${n('drafts')}]` },
    { text: str(570) }, { text: str(92) }, { text: str(601) },
  ];
}

class MessagesList extends ListScreen {
  paint(g: Parameters<ListScreen['paint']>[0]) {
    this.rows = counts();
    super.paint(g);
  }
}

export function messages(): ListScreen {
  list ??= new MessagesList(str(106), counts(), (i) => {
    if (i === 0) createMessage();
    else if (i <= 4) phone.push(new BoxesScreen(BOXES[i - 1], (k) => list!.moveTo(k + 1)));
    else if (i === 5) phone.push(templatesList());
    else if (i === 6) phone.push(settingsMenu());
    else phone.push(broadcastMenu());
  });
  return list;
}

// ---- Block number in the message path (wave 3B): the network drops a blocked sender's message
// (model/network.ts), the screen drawn again unchanged then (refs/hle/cross-block)
network.blocks = (n) => msgSettings.blocked.some((b) => b && b === n);
network.on('dropped', () => phone.invalidate(0));

// ---- the entry points other apps open (apps/entry.ts)

/** idle right: the Messages list */
entry.messages = () => phone.push(messages());
/** idle left, the dialler's Options > Send message: the editor (To filled with a number) */
entry.createMessage = (to?: string) => {
  // the key that opened it does not type into it (phone.swallowHeld; refs/hle/idle-dial-options
  // send); with a recipient it frames 42.1 ms after the digit's frame, not the editor's 20.0
  phone.swallowHeld();
  if (!to) return createMessage();
  // (wave 3B: the Composer's own opening with a recipient is Reply's 53.0; from these entries it
  // is 42.1 after the caller's frame on every path measured: the dialler's Options, Contacts and
  // Favourites' Send message, refs/hle/idle-dial-options send, cross-contacts-msg, cross-fav msg)
  const c = new Composer({ to: [to], body: true });
  const base = Object.getOwnPropertyDescriptor(c, 'lag')!.get!;
  Object.defineProperty(c, 'lag', { get: () => ({ ...base(), enter: 42.1 }) });
  phone.push(c);
};
/** a call's Options > Message (wave 3B, refs/hle/cross-incall msg): Create message (-1, the
 *  editor with To focused) or a box */
entry.messageBox = (box: number) => {
  if (box < 0) return createMessage();
  phone.push(new BoxesScreen(BOXES[box]));
};
/** the new message card's View (wave 2A's apps/idle/cards.ts): its one message in the viewer,
 *  alone (no * and # marks: refs/hle/msg-receive/07-inbox, 42.8 ms after View), else the Inbox;
 *  Back from either returns to the idle screen */
entry.readMessage = (id?: string) => {
  // after the card's own repaint request (apps/idle/cards.ts invalidates as it drops the card),
  // so the viewer's opening time decides (msg-receive frames view)
  after(0, () => {
    if (id && stores.messages().find((m) => m.id === id)?.report !== undefined) {
      // a delivery report: its page, 35.5 ms after View (wave 3C: msg-report view)
      const r = new ReportPage(null, id);
      r.lag = { ...r.lag, enter: 35.5 };
      phone.push(r);
    } else if (id) {
      const v = new MessageViewer(null, id);
      v.lag = { ...v.lag, enter: 42.8 };
      phone.push(v);
    } else phone.push(new BoxesScreen('inbox'));
  });
};

/** Settings > Phone > Shortcuts' targets that are Messages screens (wave 2J's registry): Inbox
 *  opens the boxes on the Inbox, Voice mail connects to the voice server (with none set, its
 *  editor: NOT DONE). Neither was captured from a shortcut. */
registerShortcut('inbox', () => phone.push(new BoxesScreen('inbox')));
registerShortcut('voicemail', () => connectVoiceServer());

/** a long message's part before its last: the firmware sends the screen again, unchanged
 *  (wave 3C: refs/hle/msg-long-receive arrive, 23304.6) */
network.on('smsPart', () => phone.invalidate(0));
