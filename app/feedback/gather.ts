// What the app was showing, for a report.
import { app, S } from '../state';
import { scrub, type Report, type ReportKind, type ReportNote } from '../../core/feedback/report';
import { errors, taps } from './watch';

export function gather(kind: ReportKind, notes: ReportNote[]): Report {
  const { map, prefs, active, cursor } = S;
  const pin = S.pin?.get();
  const c = map.getCenter();
  const { page, routes } = document.body.dataset;
  return {
    version: 1,
    kind,
    sent: new Date().toISOString(),
    notes,
    withPlace: true,
    place: { centre: [c.lng, c.lat], turn: Math.round(map.getBearing()), pin: pin ? { lat: pin.lat, lng: pin.lng, name: pin.name, height: pin.elevation } : null },
    view: {
      layer: active.id,
      page: [page, routes].filter(Boolean).join(' ') || 'map',
      settings: app.settingsFor(active),
      model: prefs.layerModels[active.id] ?? 'chain',
      time: cursor.time?.toISOString() ?? null,
      zoom: Math.round(map.getZoom() * 100) / 100,
      tilt: Math.round(map.getPitch()),
      said: scrub(document.getElementById('chart-status')?.textContent?.trim() ?? ''),
    },
    app: {
      build: (import.meta.env.VITE_BUILD_COMMIT as string | undefined) ?? 'unknown',
      preview: (import.meta.env.VITE_PREVIEW as string | undefined) ?? null,
      units: prefs.units,
      theme: document.documentElement.dataset.theme ?? prefs.theme,
    },
    device: {
      userAgent: navigator.userAgent,
      screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
      installed: matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true,
      online: navigator.onLine,
      language: navigator.language,
    },
    errors: errors.map((e) => e.text),
    taps: [...taps],
  };
}

export const randomLetters = (): string => Math.random().toString(36).slice(2, 8).padEnd(6, '0');
