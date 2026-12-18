import { Emitter } from '../../model/events';
import type { CallInfo } from '../../model/network';
import { changed, keep } from '../../model/persist';

/** What other apps follow of the call screens (kept apart from them so that importing it pulls in
 *  nothing): `missed` when the end screen of a call not answered (Call missed, Rejected: both are
 *  missed calls, probe in1) closes and the idle screen's card is due (wave 2A's cards.ts draws it
 *  with the idle screen it returns to). */
export const callEvents = new Emitter<{ missed: [CallInfo]; seen: [] }>();
// `seen` (wave 3B): the call log's lists were opened, so the missed calls count starts again (refs/
// hle/cross-reject-log: a call rejected, Recent contacts opened, then another: "1 Missed call";
// probe f2: End and Exit on the card keep counting)

/** The Call manager's durations (Call log > Call manager > Call duration), in seconds as the call
 *  screen's timer counted them: kept apart from the log (refs/hle/calls-log 26-duration: deleting
 *  a number's calls leaves them; the last call, a missed one, 00:00:00). Kept in the phone's
 *  flash. */
export const callTimes = { last: 0, dialled: 0, received: 0 };
keep('nor', 'calltimes', (v) => Object.assign(callTimes, v as object), () => callTimes);

/** a call ended after `seconds` of conversation (0: never answered) */
export function countCall(dir: 'mo' | 'mt', seconds: number) {
  callTimes.last = seconds;
  if (dir === 'mo') callTimes.dialled += seconds;
  else callTimes.received += seconds;
  changed();
}

/** (wave 3B) whether the call log's Missed calls list is open (apps/calllog sets it): a call missed
 *  then raises no card, the list shows it (refs/hle/cross-missed-list) */
export const callLogView = { missedOpen: () => false };
