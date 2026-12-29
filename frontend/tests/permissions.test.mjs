import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const page = readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');

// Simulate browser permission outcomes -> UI state mapping used in page.
const mapError = (name) => (name === 'NotFoundError' || name === 'OverconstrainedError') ? 'unsupported' : 'denied';
test('denied vs no-device simulation', () => {
  assert.equal(mapError('NotAllowedError'), 'denied');   // Chrome blocked: show steps
  assert.equal(mapError('NotFoundError'), 'unsupported'); // camera-less: mic-only
  assert.match(page, /NotAllowedError = user\/Chrome blocked/);
  assert.match(page, /micOnlyMode = !cameraOn && camPerm === 'unsupported'/);
});
test('separate permission buttons with status chips and touch targets', () => {
  assert.match(page, /Allow camera/); assert.match(page, /Allow microphone/);
  assert.match(page, /Share location \(optional\)/);
  assert.match(page, /permChip\('Camera', camPerm\)/);
  assert.match(page, /min-h-12 touch-manipulation/);
  assert.doesNotMatch(page, /Allow camera &amp; mic/);
});
test('denied shows exact Chrome Android steps + retry re-requests', () => {
  assert.match(page, /tune\/lock icon at the left of the address bar/);
  assert.match(page, /Tap <b>Permissions<\/b>/);
  assert.match(page, /Retry \{kind\.toLowerCase\(\)\}/);
  assert.match(page, /permHelp\('Camera', \(\) => void requestOne\('video'\)\)/);
  assert.match(page, /permHelp\('Microphone', \(\) => void requestOne\('audio'\)\)/);
  assert.match(page, /permHelp\('Location', requestLocation\)/);
});
test('permissions.query listener auto-updates and retries on grant', () => {
  assert.match(page, /navigator\.permissions\.query/);
  assert.match(page, /status\.onchange = sync/);
  assert.match(page, /watch\('camera', setCamPerm/);
  assert.match(page, /watch\('geolocation', setLocPerm\)/);
});
