// Sends a performance recording (app/perf/recorder.ts) the way a comment goes. It holds no places.
import type { Recording } from '../../core/perf/recording';
import { reportFolder, withoutPlace } from '../../core/feedback/report';
import { gather, randomLetters } from './gather';
import { sendReport, textFile } from './send';

export async function sendRecording(r: Recording): Promise<string> {
  const said = await sendReport(reportFolder('recording', new Date(), randomLetters()), [
    textFile('recording.json', JSON.stringify(r)),
    textFile('report.json', JSON.stringify(withoutPlace(gather('recording', [])), null, 1)),
  ]);
  return said === 'sent' ? 'Sent' : said === 'waiting' ? 'Goes out later' : 'Link ended';
}
