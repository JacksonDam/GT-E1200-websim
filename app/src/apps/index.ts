import { phone, type Screen } from '../mmi/phone';
import { Cell } from '../mmi/screens/menu';
import { settingsList } from './settings/settings';
import { profilesList } from './settings/profiles';
import { callList, callLog } from './calllog/calllog';
import { messages } from './messages/messages';
import { memoList } from './memo/memo';
import { calendar } from './calendar/calendar';
import { alarmList } from './alarms/alarms';
import { contacts } from './contacts/contacts';
import { gameScreen } from './game/screen';
import { applications } from './applications/applications';
import { registerShortcut } from './settings/phone';
import { entry } from './entry';
import { sim } from '../model/sim';
import { noSim } from './idle/idle';
import { privacyCell } from './settings/security';
import './calls/calls';   // the call screens follow the network's calls from power-on
import './calls/fake';

/** What the main menu's cells open (wired so far: Call log, Contacts, Calendar, Game, Messages,
 *  Memo, Applications, Alarms, Settings). */
export function openCell(cell: Cell, _digit = false) {
  // without a SIM, Messages answers "Insert SIM card" over the menu (wave 2A, refs/hle/
  // idle-menu-nosim: by OK, the left soft key or 5)
  if (cell === Cell.Messages && !sim.present) return noSim();
  const s: Screen | null = cell === Cell.Settings ? settingsList() : cell === Cell.CallLog ? callLog()
    : cell === Cell.Messages ? messages() : cell === Cell.Memo ? memoList() : cell === Cell.Game ? gameScreen()
    : cell === Cell.Applications ? applications() : cell === Cell.Contacts ? contacts() : cell === Cell.Calendar ? calendar()
    : cell === Cell.Alarms ? alarmList() : null;
  if (s) privacyCell(cell, () => phone.push(s));   // wave 2K: the privacy lock asks first
}

// the entry points that exist so far (apps/entry.ts; wave 2A's idle keys and dialler use them)
entry.profiles ??= (fromIdle) => profilesList(fromIdle);
entry.recentCalls ??= (tab) => phone.push(callList(tab));
entry.messages ??= () => phone.push(messages());
entry.calendar ??= () => phone.push(calendar());
// what the idle screen's shortcuts open besides the entries (Settings > Phone > Shortcuts)
registerShortcut('call-log', () => phone.push(callLog()));
registerShortcut('alarms', () => phone.push(alarmList()));
