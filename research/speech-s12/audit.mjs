import {inspectWatchPage} from './watch.mjs';
import {inventory, projectMediaCue} from './session.mjs';
import {readFileSync} from 'node:fs';

const [snapshot, ...pages] = process.argv.slice(2);
if (!snapshot) throw new Error('Usage: node audit.mjs SNAPSHOT [SESSION_INDEX=WATCH_HTML ...]');
const sessions = inventory(snapshot);
const total = key => sessions.reduce((count, row) => count + (row.chat[key] ?? 0), 0);
console.log(JSON.stringify({
  sessions: sessions.length,
  validIds: sessions.filter(row => row.videoId).length,
  uniqueIds: new Set(sessions.flatMap(row => row.videoId ? [row.videoId] : [])).size,
  storedPlatformStarts: sessions.filter(row => row.platformStartedAt !== null).length,
  chatRows: total('total'),
  nonEmptyChatRows: total('text'),
  sameClockRows: total('sameClock'),
  samples: pages.map(entry => {
    const separator = entry.indexOf('=');
    const row = sessions[Number(entry.slice(0, separator))];
    if (separator < 1 || !row?.videoId) throw new Error('Expected SESSION_INDEX=WATCH_HTML');
    const result = inspectWatchPage(readFileSync(entry.slice(separator + 1), 'utf8'), row.videoId);
    const start = Date.parse(result.broadcastStart);
    const end = Date.parse(result.broadcastEnd);
    return {
      sample: row.sample,
      aiStatus: row.aiStatus,
      ...result,
      monitorOffsetMs: Number.isFinite(start) ? row.startedAt - start : null,
      firstChatOffsetMs: Number.isFinite(start) && row.chat.firstAt !== null ? row.chat.firstAt - start : null,
      lastChatOffsetMs: Number.isFinite(start) && row.chat.lastAt !== null ? row.chat.lastAt - start : null,
      durationDeltaMs: result.durationSeconds ? result.durationSeconds * 1000 - (end - start) : null,
      alignment: projectMediaCue({startMs: 0, endMs: 1}, null)
    };
  })
}, null, 2));
