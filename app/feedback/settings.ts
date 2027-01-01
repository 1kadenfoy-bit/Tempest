// The testing part of Settings: paste a tester link (an installed iPhone app
// does not share what Safari keeps, so the link is pasted there once), or the
// key it is made from, which gives the link to send a tester.
import { el } from '../shell/dom';
import { keyOpens } from './send';
import { dropTester, keepTester, linkFor, readTyped, tester } from './tester';

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-CA', { day: 'numeric', month: 'long', year: 'numeric' });

export function testingPart(): HTMLElement {
  const part = el('div', 'group');
  part.id = 'testing';
  const draw = (said = '') => {
    const t = tester();
    part.replaceChildren(el('span', 'group-title', 'Testing'));
    const card = el('div', 'row-card');
    const status = el('p', 'panel-note', said);
    status.setAttribute('role', 'status');
    const button = (id: string, text: string, tap: (b: HTMLButtonElement) => void) => {
      const b = el('button', 'switch-row', text);
      b.id = id;
      b.addEventListener('click', () => tap(b));
      card.append(b);
    };
    if (t) {
      if (t.maker) button('share-tester-link', 'Share the tester link', () => void share(linkFor(t)).then((x) => { status.textContent = x; }));
      button('stop-testing', 'Stop sending feedback', () => { dropTester(); void import('./index').then((m) => m.stopFeedback()); draw('The feedback button is off.'); });
      part.append(card, el('p', 'panel-note', `The feedback button is on until ${day(t.until)}.`), status);
      return;
    }
    const field = el('input', 'search-field');
    field.id = 'tester-link';
    field.type = 'password';
    field.autocomplete = 'off';
    field.placeholder = 'Paste your tester link';
    field.setAttribute('aria-label', 'Tester link');
    card.append(field);
    button('use-tester-link', 'Turn on feedback', (b) => void (async () => {
      const typed = readTyped(field.value);
      if (!typed) { status.textContent = 'That is not a tester link, or it has ended.'; return; }
      b.disabled = true;
      status.textContent = 'Checking…';
      const opens = await keyOpens(typed.key);
      b.disabled = false;
      if (opens !== true) { status.textContent = opens === null ? 'GitHub could not be reached. Try again with a connection.' : 'GitHub does not accept this link’s key.'; return; }
      keepTester(typed);
      (await import('./index')).startFeedback();
      draw('The feedback button is on.');
    })());
    part.append(card, el('p', 'panel-note', 'Only for people asked to test the app.'), status);
  };
  draw();
  return part;
}

async function share(link: string): Promise<string> {
  try {
    if (navigator.share) { await navigator.share({ url: link }); return 'Shared. Send it only to people you trust.'; }
    await navigator.clipboard.writeText(link);
    return 'Copied. Send it only to people you trust.';
  } catch (err) {
    return (err as Error).name === 'AbortError' ? '' : 'The link could not be shared.';
  }
}
