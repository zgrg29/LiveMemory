import {workerData, parentPort} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {searchContent} from './content.mjs';

const {file, options, cursor, youtubeDays} = workerData;
const db = new DatabaseSync(file, {readOnly: true});
let result;
try {
  db.exec('PRAGMA query_only = ON; PRAGMA busy_timeout = 200');
  result = searchContent(db, options, cursor, {youtubeDays});
} finally {
  db.close();
}
parentPort.postMessage(result);
