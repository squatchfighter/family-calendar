// Locks events.json with the wall passcode (WALL_PASSCODE secret) so only devices that
// know it can read the calendar. The page unlocks it with site/sjcl.js.
// Format: AES-256-GCM, key = PBKDF2-SHA256(passcode, salt, iter); ct = base64(ciphertext + 16-byte tag).
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';

const ITER = 50000;
const SALT = 'ZmFtaWx5LXdhbGwtY2FsZW5kYXI=';   // not secret; fixed so each device derives its key only once
const MIN_LENGTH = 16;

// Capitals, spaces and punctuation don't matter when typing the passcode
export const cleanPasscode = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const deriveKey = (pass, salt, iter) => pbkdf2Sync(cleanPasscode(pass), Buffer.from(salt, 'base64'), iter, 32, 'sha256');

export function lock(data, pass, optional) {
  if (cleanPasscode(pass).length < MIN_LENGTH && optional) return null;
  if (cleanPasscode(pass).length < MIN_LENGTH) throw new Error(`WALL_PASSCODE needs at least ${MIN_LENGTH} letters and numbers`);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', deriveKey(pass, SALT, ITER), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final(), c.getAuthTag()]);
  return { locked: 1, generated: data.generated, pageVersion: data.pageVersion,
    salt: SALT, iter: ITER, iv: iv.toString('base64'), ct: ct.toString('base64') };
}

export function unlock(box, pass) {
  const buf = Buffer.from(box.ct, 'base64');
  const d = createDecipheriv('aes-256-gcm', deriveKey(pass, box.salt, box.iter), Buffer.from(box.iv, 'base64'));
  d.setAuthTag(buf.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(0, -16)), d.final()]).toString('utf8'));
}
