import { str } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { OptionsPopup } from '../../mmi/screens/options';
import { stores } from '../../model/stores';
import { entry } from '../entry';
import { ContactView } from './view';
import { contactForm } from './create';
import { messageNumber } from './favourites';

/**
 * View contact details (wave 3B): a saved number's contact from the call log's options (and a
 * call's: refs/hle/cross-log-contact details, cross-incall): the contact's view alone (no arrows),
 * on its Name. Options: Edit, Send message, Delete (details-opts);
 * Back returns where it came from.
 *
 * NOT ESTABLISHED: what Edit and Delete do from here (the Contact list's view's work is used).
 */
export function contactDetails(number: string) {
  const c = stores.lookup(number);
  if (!c) return;
  const v: ContactView = new ContactView([c], 0, {
    options: () => {
      const o: OptionsPopup = new OptionsPopup([103, 586, 99].map((i) => ({ text: str(i) })), ([i]) => {
        phone.pop(o);
        if (i === 0) phone.push(contactForm(c.storage, '', () => phone.pop(v), c));
        else if (i === 1) messageNumber(number);
        else {
          stores.deleteContact(c.id);
          phone.pop(v);
        }
      });
      o.lag = { enter: 13.3, update: 7.6 };
      phone.push(o);
    },
  });
  // drawn 10.0 ms after the options' move frame (cross-log-contact details, cross-incall details)
  v.lag = { ...v.lag, enter: 10.0 };
  phone.push(v);
}
entry.contactDetails = contactDetails;
