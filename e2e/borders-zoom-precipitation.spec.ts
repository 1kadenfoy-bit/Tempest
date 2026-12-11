// Area: weather
// Precipitation on Auto, zoomed out from 10 to 3 and back at Squamish (e2e/borders-zoom.ts).
// One file per layer so the GitHub machines share the zoom tests (Dec 10).
import { test } from './fixtures';
import { zoomTest } from './borders-zoom';

test.use({ weather: 'borders' });

zoomTest('precipitation', 'Precipitation');
