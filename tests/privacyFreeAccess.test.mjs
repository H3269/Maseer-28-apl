import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('privacy export, backup, archive export and deletion utilities remain independent of paid access', async () => {
  const [localData, deletion, backup, archive, app] = await Promise.all([
    read('../src/features/privacy/localData.js'),
    read('../src/features/privacy/dataDeletion.js'),
    read('../src/features/privacy/privacyBackup.js'),
    read('../src/features/journey/archiveExport.js'),
    read('../src/App.jsx'),
  ]);
  for (const [name, source] of [
    ['local data export/delete', localData],
    ['complete local deletion', deletion],
    ['privacy backup/restore', backup],
    ['archive export', archive],
  ]) {
    assert.doesNotMatch(source, /hasResourceAccess|canAccessResource|requestUpgrade|isFullAccessEntitlement|entitlement/i, name);
  }
  assert.match(localData, /export function readLocalUserData/);
  assert.match(localData, /export function deleteLocalUserData/);
  assert.match(deletion, /export async function executeCompleteLocalDataDeletion/);
  assert.match(backup, /export async function createPrivacyBackup/);
  assert.match(backup, /export async function restorePrivacyBackup/);
  assert.match(archive, /export async function exportArchivesZip/);
  assert.match(app, /screen === 'archive' && <Archive/);
  assert.match(app, /screen === 'profile' && <ProfileScreen/);
  assert.doesNotMatch(app, /if \(screen === 'archive' && !hasResourceAccess/);
  assert.doesNotMatch(app, /if \(screen === 'profile' && !hasResourceAccess/);
});
