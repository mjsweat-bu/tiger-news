import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  b64urlEncode, b64urlDecode, encryptPayload, vapidAuthorization, generateVapidKeys, sendPush,
} from '../src/webpush.js';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

// A browser-side subscription: its own ECDH key pair + 16-byte auth secret.
async function fakeBrowser() {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await subtle.exportKey('raw', kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, keys: { p256dh: b64urlEncode(pub), auth: b64urlEncode(auth) } };
}

async function hkdf(salt, ikm, info, len) {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

// Independent decryption following RFC 8291 from the receiver's side.
async function decrypt(body, browser) {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset).getUint32(16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const uaPublic = b64urlDecode(browser.keys.p256dh);
  const asKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, browser.kp.privateKey, 256));
  const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(b64urlDecode(browser.keys.auth), ecdh, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext));
  assert.equal(plain.at(-1), 2, 'last-record padding delimiter');
  return { rs, idlen, text: new TextDecoder().decode(plain.slice(0, -1)) };
}

test('base64url round-trips', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(67));
  assert.deepEqual(b64urlDecode(b64urlEncode(bytes)), bytes);
  assert.doesNotMatch(b64urlEncode(bytes), /[+/=]/);
});

test('encrypted payload decrypts back to the original (RFC 8291)', async () => {
  const browser = await fakeBrowser();
  const msg = JSON.stringify({ title: 'Auburn wins! 31–17', url: '/#/game/football/401' });
  const body = await encryptPayload(msg, browser.keys);
  const out = await decrypt(body, browser);
  assert.equal(out.text, msg);
  assert.equal(out.rs, 4096);
  assert.equal(out.idlen, 65);
});

test('VAPID header carries a valid ES256 JWT for the push service origin', async () => {
  const keys = await generateVapidKeys();
  const header = await vapidAuthorization('https://web.push.apple.com/abc123', { ...keys, subject: 'https://example.com' }, Date.UTC(2026, 11, 14));
  const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, keys.publicKey);
  const [h, c, sig] = jwt.split('.');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(b64urlDecode(h))), { typ: 'JWT', alg: 'ES256' });
  const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.equal(claims.sub, 'https://example.com');
  assert.equal(claims.exp, Date.UTC(2026, 11, 14) / 1000 + 12 * 3600);
  const pub = await subtle.importKey('raw', b64urlDecode(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64urlDecode(sig), enc.encode(`${h}.${c}`));
  assert.ok(ok, 'signature verifies with the public key');
});

test('sendPush posts the right headers and flags expired subscriptions', async () => {
  const browser = await fakeBrowser();
  const vapid = { ...(await generateVapidKeys()), subject: 'https://example.com' };
  let seen;
  const ok = await sendPush({ endpoint: 'https://push.example/1', keys: browser.keys }, { title: 'Hi' }, vapid, {
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return new Response(null, { status: 201 });
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['Content-Encoding'], 'aes128gcm');
  assert.match(seen.init.headers.Authorization, /^vapid t=/);
  assert.equal((await decrypt(seen.init.body, browser)).text, '{"title":"Hi"}');

  const gone = await sendPush({ endpoint: 'https://push.example/2', keys: browser.keys }, { title: 'Hi' }, vapid, {
    fetchImpl: async () => new Response('gone', { status: 410 }),
  });
  assert.equal(gone.gone, true);
});
