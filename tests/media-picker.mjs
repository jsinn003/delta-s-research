import assert from 'node:assert/strict';
import {mediaResults,mediaName} from '../admin/media.mjs';
const paths=['images/Chart 20.png','images/Chart 2.png','images/Market.png'];
assert.deepEqual(mediaResults(paths,'  chart  ','name',{}),[paths[1],paths[0]]);
assert.deepEqual(mediaResults(paths,'','recent',{[paths[2]]:125,[paths[0]]:100}),[paths[2],paths[0],paths[1]]);
assert.deepEqual(mediaResults(paths,'','recent',{}),mediaResults(paths,'','name',{}));
assert.equal(mediaName(paths[0]),'Chart 20.png');
console.log('Media picker filename search, numeric ordering, known-time ordering, and unknown-time fallback');
