import { createRoot } from 'react-dom/client';
import { Device } from './device/Device';
import { installFlowApi } from './system/flow';
import { startLive, settle } from './system/clock';
import { QP, FLOW } from './system/qp';
import { setLang } from './gfx/res';
import { powerOn } from './mmi/system';
import { playKey } from './model';

if (QP.get('lang') === 'pl') setLang('pl');
document.body.style.cssText = 'margin:0;background:#161618;overflow:hidden';
installFlowApi();
powerOn();
settle();

// the play window's letter keys (e1200-hle README): C charger, I a call from 5550003, O the far
// end hangs up, M an SMS, S one signal bar less (from none back to five), N coverage off/on
if (!FLOW) {
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (!playKey(e.code)) return;
    settle();
  });
  startLive();
}

createRoot(document.getElementById('root')!).render(<Device />);
