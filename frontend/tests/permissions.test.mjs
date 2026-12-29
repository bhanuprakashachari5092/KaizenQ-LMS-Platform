import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const page = readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
const mapError = (name) => (name === 'NotFoundError' || name === 'OverconstrainedError') ? 'unsupported' : 'denied';
test('denied vs no-device simulation', () => {
  assert.equal(mapError('NotAllowedError'), 'denied');
  assert.equal(mapError('NotFoundError'), 'unsupported');
  assert.match(page, /NotAllowedError = user\/Chrome blocked/);
  assert.match(page, /micOnlyMode = !cameraOn && camPerm === 'unsupported'/);
});
test('one compact card: 3 rows Camera/Mic/Location with Allow/Retry', () => {
  assert.match(page, /permRow\(<Video size=\{17\} \/>, 'Camera', camPerm/);
  assert.match(page, /permRow\(<Mic size=\{17\} \/>, 'Microphone', micPerm/);
  assert.match(page, /permRow\(<MapPin size=\{17\} \/>, 'Location', locPerm, requestLocation, true\)/);
  assert.match(page, /state === 'denied' \? 'Retry'/);
  assert.match(page, /min-h-11 shrink-0 touch-manipulation/);
  assert.doesNotMatch(page, /permHelp|permChip/);
});
test('blocked steps shown once, not repeated per permission', () => {
  assert.equal((page.match(/Blocked in Chrome\?/g) || []).length, 1);
  assert.match(page, /anyPermDenied &&/);
  assert.match(page, /tune\/lock icon beside the address bar/);
  assert.doesNotMatch(page, /is blocked in Chrome<\/b>/);
});
test('permissions.query listener auto-updates and retries on grant', () => {
  assert.match(page, /navigator\.permissions\.query/);
  assert.match(page, /status\.onchange = sync/);
  assert.match(page, /watch\('camera', setCamPerm/);
  assert.match(page, /watch\('geolocation', setLocPerm\)/);
});
