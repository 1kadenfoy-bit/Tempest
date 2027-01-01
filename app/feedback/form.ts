// The comment form: the screen as a picture, a tap on it puts a numbered dot
// with words of its own, and Send shows what goes. No v8 design: built from
// the app's segmented choice, switch and buttons.
import { S } from '../state';
import { el } from '../shell/dom';
import { icons } from '../shell/icons';
import { reportFolder, withoutPlace, type ReportFile, type ReportNote } from '../../core/feedback/report';
import { keptRecording } from '../perf/recording-kept';
import { gather, randomLetters } from './gather';
import { screenPicture } from './picture';
import { pictureFile, SAID, sendReport, textFile } from './send';

const TOLD = 'tempest.tester.told.v1';

export async function openForm(tab: HTMLElement): Promise<void> {
  if (document.querySelector('.fb-form')) return;
  tab.dataset.busy = 'true';
  // What was on screen when the button was tapped, not when Send is.
  const report = gather('bug', []);
  const shot = await screenPicture(S.map).catch(() => null);
  delete tab.dataset.busy;
  show(report, shot);
}

/** A picture with the dots drawn on it. */
async function withDots(url: string, dots: ReportNote[]): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d')!, ink = getComputedStyle(document.documentElement);
  g.drawImage(img, 0, 0);
  const r = c.width / 26;
  dots.forEach((d, i) => {
    const x = d.x! * c.width, y = d.y! * c.height;
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fillStyle = ink.getPropertyValue('--accent-fill');
    g.fill();
    g.lineWidth = r / 5;
    g.strokeStyle = ink.getPropertyValue('--on-fill');
    g.stroke();
    g.fillStyle = ink.getPropertyValue('--on-fill');
    g.font = `700 ${r * 1.2}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(i + 1), x, y);
  });
  return c.toDataURL('image/jpeg', 0.85);
}

/** A screenshot the tester picked, made no bigger than a screen's. */
async function smaller(file: File): Promise<string> {
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function show(report: ReturnType<typeof gather>, shot: { url: string; whole: boolean } | null): void {
  let picture = shot?.url ?? null, kind: 'bug' | 'idea' = 'bug', place = true;
  const dots: { x: number; y: number; mark: HTMLElement; row: HTMLElement; field: HTMLTextAreaElement }[] = [];

  const form = el('div', 'fb-form');
  form.dataset.feedback = '';
  form.setAttribute('role', 'dialog');
  form.setAttribute('aria-modal', 'true');
  form.setAttribute('aria-label', 'Feedback');

  const head = el('div', 'fb-head');
  const close = el('button', 'round-button fb-close');
  close.innerHTML = icons.close;
  close.setAttribute('aria-label', 'Close without sending');
  close.addEventListener('click', () => form.remove());
  head.append(el('span', 'panel-title', 'Feedback'), close);

  const choice = el('div', 'segmented');
  choice.setAttribute('role', 'group');
  choice.setAttribute('aria-label', 'Kind');
  for (const [k, label] of [['bug', 'Bug'], ['idea', 'Idea']] as const) {
    const b = el('button', undefined, label);
    b.setAttribute('aria-pressed', String(k === kind));
    b.addEventListener('click', () => { kind = k; choice.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
    choice.append(b);
  }

  const hint = el('p', 'panel-note', 'Tap the picture where you mean. Each tap adds a numbered dot.');
  const board = el('div', 'fb-board');
  const img = el('img', 'fb-picture');
  img.alt = 'Your screen';
  img.draggable = false;
  board.append(img);
  const rows = el('div', 'fb-rows');

  const renumber = () => dots.forEach((d, i) => {
    d.mark.textContent = String(i + 1);
    d.row.querySelector('.fb-number')!.textContent = String(i + 1);
    d.field.setAttribute('aria-label', `Comment ${i + 1}`);
  });
  img.addEventListener('click', (e) => {
    if (dots.length >= 9) return;
    const box = img.getBoundingClientRect(), x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
    const mark = el('span', 'fb-dot'), row = el('div', 'fb-row'), field = el('textarea', 'fb-words'), drop = el('button', 'fb-drop');
    mark.style.left = `${x * 100}%`;
    mark.style.top = `${y * 100}%`;
    field.rows = 2;
    field.maxLength = 2000;
    field.placeholder = 'What about this spot?';
    drop.innerHTML = icons.close;
    drop.setAttribute('aria-label', 'Remove this dot');
    const d = { x, y, mark, row, field };
    drop.addEventListener('click', () => { mark.remove(); row.remove(); dots.splice(dots.indexOf(d), 1); renumber(); });
    row.append(el('span', 'fb-dot fb-number'), field, drop);
    board.append(mark);
    rows.append(row);
    dots.push(d);
    renumber();
    field.focus();
  });

  const whole = el('textarea', 'fb-words');
  whole.rows = 3;
  whole.maxLength = 4000;
  whole.placeholder = 'Anything else, or about the whole screen';
  whole.setAttribute('aria-label', 'Comment on the whole screen');

  const own = el('label', 'text-button fb-own', 'Use a screenshot of your own instead');
  const pick = el('input');
  pick.type = 'file';
  pick.accept = 'image/*';
  own.append(pick);
  pick.addEventListener('change', () => {
    const file = pick.files?.[0];
    if (file) void smaller(file).then((url) => { picture = url; draw(); }, () => say('That picture could not be read.'));
  });

  const sw = el('button', 'switch-row');
  sw.setAttribute('role', 'switch');
  sw.append(el('span', undefined, 'Include the place'), Object.assign(el('span', 'switch'), { innerHTML: '<span></span>' }));
  sw.addEventListener('click', () => { place = !place; draw(); });
  const placeNote = el('p', 'panel-note');

  const status = el('p', 'panel-note fb-status');
  status.setAttribute('role', 'status');
  const say = (text: string) => { status.textContent = text; };
  const send = el('button', 'fb-send', 'Send');

  const told = localStorage.getItem(TOLD) === 'yes';
  const first = el('p', 'fb-told', 'This sends a picture of your screen, the place on the map, and details about your phone to Kaden and the AI that helps build the app. It is stored privately on GitHub and deleted after testing. Anyone with your tester link could open it, so please keep the link to yourself.');
  first.hidden = told;

  const withRecording = keptRecording() ? ' The performance recording on this phone goes with it.' : '';
  const draw = () => {
    sw.setAttribute('aria-checked', String(place));
    placeNote.textContent = place
      ? 'Sent: your comments, this picture, the map’s place and pin, the layer and time, your phone’s model and browser, and the last errors and taps.'
      : 'Sent: your comments, the layer and time, your phone’s model and browser, and the last errors and taps. Not sent: the picture, the map’s place and the pin. A place you write in a comment is still sent.';
    placeNote.textContent += withRecording;
    if (picture) img.src = picture;
    board.hidden = hint.hidden = !picture || !place;
    own.hidden = !place;
    dots.forEach((d) => { d.row.querySelector<HTMLElement>('.fb-number')!.hidden = !place; });
  };
  draw();
  if (!shot?.whole) say(shot ? 'This browser can only picture the map. Add a screenshot of your own if the cards matter.' : 'This browser cannot picture the screen. Add a screenshot of your own if it helps.');

  send.addEventListener('click', () => void (async () => {
    const notes: ReportNote[] = dots.map((d) => ({ x: Math.round(d.x * 1000) / 1000, y: Math.round(d.y * 1000) / 1000, text: d.field.value.trim() }));
    const rest = whole.value.trim();
    if (!rest && !notes.some((n) => n.text)) { say('Write a few words first.'); whole.focus(); return; }
    send.disabled = true;
    say('Sending…');
    try {
      const at = new Date();
      const files: ReportFile[] = [];
      if (picture && place) files.push(pictureFile('picture.jpg', await withDots(picture, notes)));
      const kept = keptRecording();
      if (kept) files.push(textFile('recording.json', JSON.stringify(kept.recording)));
      const all = { ...report, kind, sent: at.toISOString(), notes: rest ? [...notes, { text: rest }] : notes };
      // Last, so a report with its report.json is whole.
      files.push(textFile('report.json', JSON.stringify(place ? all : withoutPlace(all), null, 1)));
      const said = await sendReport(reportFolder(kind, at, randomLetters()), files);
      try { localStorage.setItem(TOLD, 'yes'); } catch { /* told again next time */ }
      const thanks = el('p', 'fb-thanks', SAID[said]);
      const done = el('button', 'fb-send', 'Done');
      done.addEventListener('click', () => form.remove());
      body.replaceChildren(thanks, done);
      if (said === 'sent') setTimeout(() => form.remove(), 2500);
    } catch (err) {
      send.disabled = false;
      say(err instanceof Error && err.message ? err.message : 'It could not be sent.');
    }
  })());

  const body = el('div', 'fb-body');
  body.append(choice, hint, board, rows, whole, own, sw, placeNote, first, status, send);
  form.append(head, body);
  document.body.append(form);
}
