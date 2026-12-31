// Well-known hikes in the US that need a permit, a ticket or a booking, in short
// words with the page of who gives them out. The map marks few of these (FLAGS.permit
// in hike-files.ts is what it does say), so this list is made by hand, from the
// agencies' own pages and Recreation.gov, read Dec 31, 2026. Dates and rules change: the
// words stay general and the link is there to check. No UI here.
import { metres, type LngLat } from './join';

export interface Permit { says: string; who: string; url: string }
interface Listed extends Permit { /** A hike that passes one of these places needs it. */ at: LngLat[] }

/** How close a hike passes, metres. */
const REACH = 150;

const LIST: Listed[] = [
  { at: [[-119.53325, 37.746]], says: 'Everyone needs a permit while the cables are up, about late May to mid October. They are drawn by lottery.', who: 'Yosemite National Park', url: 'https://www.nps.gov/yose/planyourvisit/hdpermits.htm' },
  { at: [[-112.94799, 37.26931]], says: 'Everyone needs a permit past Scout Lookout, all year. They are drawn by lottery, some of them the day before.', who: 'Zion National Park', url: 'https://www.nps.gov/zion/planyourvisit/angels-landing-hiking-permits.htm' },
  { at: [[-113.05196, 37.30936]], says: 'The Subway needs a permit.', who: 'Zion National Park', url: 'https://www.nps.gov/zion/planyourvisit/thesubway.htm' },
  { at: [[-112.83876, 37.38537]], says: 'Walking the Narrows from the top down needs a permit, for one day too.', who: 'Zion National Park', url: 'https://www.nps.gov/zion/planyourvisit/narrowspermits.htm' },
  { at: [[-109.56051, 38.74305]], says: 'The Fiery Furnace needs a permit booked ahead, or a ranger’s tour.', who: 'Arches National Park', url: 'https://www.nps.gov/arch/planyourvisit/fiery-furnace-permit.htm' },
  { at: [[-78.31417, 38.55179]], says: 'Everyone needs a day ticket, bought ahead, from March through November.', who: 'Shenandoah National Park', url: 'https://www.nps.gov/shen/planyourvisit/faqs-oldrag.htm' },
  { at: [[-112.69785, 36.25521], [-112.70858, 36.26318]], says: 'No day hikes: only with a booked night in Supai or at the campground.', who: 'Grand Canyon National Park, for the Havasupai Tribe', url: 'https://www.nps.gov/grca/planyourvisit/havasupai.htm' },
  { at: [[-118.29214, 36.57859], [-118.27848, 36.56312], [-118.25878, 36.57133]], says: 'The Whitney Zone needs a permit, for one day too. From May to the start of November they are drawn by lottery.', who: 'Recreation.gov', url: 'https://www.recreation.gov/permits/445860' },
  { at: [[-122.19553, 46.19139]], says: 'Everyone needs a climbing permit above 4,800 ft (1,460 m), all year.', who: 'Recreation.gov', url: 'https://www.recreation.gov/permits/4675309' },
  { at: [[-107.19151, 39.6013]], says: 'Everyone needs a permit for a set time, all year.', who: 'the City of Glenwood Springs', url: 'https://visitglenwood.com/hanginglake/' },
  { at: [[-112.0063, 36.9959]], says: 'The Wave needs a permit. They are drawn by lottery, some of them two days before.', who: 'the Bureau of Land Management', url: 'https://www.blm.gov/programs/recreation/permits-and-passes/lotteries-and-permit-systems/arizona/coyote-buttes-north' },
  { at: [[-112.02433, 37.01902], [-112.00054, 37.06681]], says: 'Needs a day permit, paid at the trailhead. It does not cover the Wave.', who: 'the Bureau of Land Management', url: 'https://www.blm.gov/visit/wire-pass-day-use' },
  { at: [[-121.73607, 44.03109], [-121.76579, 44.03532]], says: 'This trailhead needs a day permit, booked ahead, from June 15 to October 15.', who: 'Recreation.gov', url: 'https://www.recreation.gov/ticket/facility/300009' },
  { at: [[-120.79856, 47.47681], [-120.83246, 47.49837]], says: 'Nights out need a permit from May 15 to October 31, drawn by lottery. For the day, fill in the free one at the trailhead.', who: 'Recreation.gov', url: 'https://www.recreation.gov/permits/233273' },
  { at: [[-159.61868, 22.18942], [-159.62049, 22.19058]], says: 'Past Hanakāpīʻai you need a camping permit, even for the day.', who: 'Hawaiʻi State Parks', url: 'https://dlnr.hawaii.gov/dsp/hiking/kauai/kalalau-trail/' },
  { at: [[-159.59497, 22.18559]], says: 'Entry to Hāʻena State Park must be booked ahead.', who: 'Hawaiʻi State Parks', url: 'https://dlnr.hawaii.gov/dsp/hiking/kauai/kalalau-trail/' },
];

/** What is known of a permit along a line, or null. The first in the list that fits. */
export function permitOn(line: readonly LngLat[]): Permit | null {
  if (!line.length) return null;
  const near = LIST.find((p) => p.at.some((a) => line.some((q, i) => passes(a, q, line[i + 1] ?? q))));
  return near ? { says: near.says, who: near.who, url: near.url } : null;
}

/** Whether the piece between two points of a line comes within reach of a place. */
function passes(at: LngLat, a: LngLat, b: LngLat): boolean {
  if (Math.abs(a[0] - at[0]) > 0.5 || Math.abs(a[1] - at[1]) > 0.5) return false;
  const kx = Math.cos((at[1] * Math.PI) / 180), dx = (b[0] - a[0]) * kx, dy = b[1] - a[1], d2 = dx * dx + dy * dy;
  const t = d2 ? Math.max(0, Math.min(1, ((at[0] - a[0]) * kx * dx + (at[1] - a[1]) * dy) / d2)) : 0;
  return metres(at, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) <= REACH;
}
