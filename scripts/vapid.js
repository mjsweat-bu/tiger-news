// Prints a fresh pair of alert signing keys (VAPID), e.g. for a hosting provider's secrets.
import { generateVapidKeys } from '../src/webpush.js';

const keys = await generateVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
