import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const draftPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');

function readRules(): string {
  if (fs.existsSync(rulesPath)) return fs.readFileSync(rulesPath, 'utf8');
  return fs.readFileSync(draftPath, 'utf8');
}

test('Dirty Dozen security invariants are structurally enforced in Firestore rules', () => {
  const rules = readRules();

  // 1. Default deny catch-all at top
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // 2. Verified email requirement on write primitives & admin check
  assert.match(rules, /request\.auth\.token\.email_verified == true/);

  // 3. PII isolation on users/{userId}/private/{docId}
  assert.match(rules, /match \/private\/\{docId\}/);
  assert.match(rules, /allow get: if isOwner\(userId\) && docId == 'profile'/);

  // 4. No blanket list on trips or tripInvites
  assert.match(rules, /match \/tripInvites\/\{joinCode\}[\s\S]*?allow list: if false;/);
  assert.match(rules, /match \/trips\/\{tripId\}[\s\S]*?allow list: if isVerifiedUser\(\)\s*&& \(request\.auth\.uid in existing\(\)\.memberUids \|\| isAppAdmin\(\)\);/);

  // 5. Shadow field prevention via hasOnly on every entity blueprint
  for (const fn of [
    'isValidUserPublic',
    'isValidUserPrivate',
    'isValidTrip',
    'isValidTripInvite',
    'isValidTripMember',
    'isValidTripStop',
    'isValidTripExpense',
    'isValidTripSettlement',
  ]) {
    const idx = rules.indexOf(`function ${fn}(`);
    assert.ok(idx !== -1, `Missing validation blueprint ${fn}`);
    const slice = rules.slice(idx, idx + 1500);
    assert.match(slice, /keys\(\)\.hasOnly\(/, `${fn} must enforce keys().hasOnly()`);
  }

  // 6. Strict ID regex guard and size bounds
  assert.match(rules, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 7. Temporal integrity using request.time
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);

  // 8. Terminal state locking for closed trips
  assert.match(rules, /isTripActive\(tripId\)/);
  assert.match(rules, /existing\(\)\.status == 'active'/);

  // 9. Action-based updates with affectedKeys().hasOnly()
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);

  // 10. Non-admin cannot set adminOverrideMemberIds on expenses
  assert.match(rules, /incoming\(\)\.adminOverrideMemberIds\.size\(\) == 0/);
});
