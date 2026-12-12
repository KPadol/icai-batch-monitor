const RESERVED_HANDLES = new Set(['admin', 'administrator', 'root', 'system', 'icai', 'default', 'all']);

export function normalizeHandle(raw) {
  const h = String(raw || '').trim().toLowerCase().replace(/^@+/, '');
  if (!/^[a-z0-9._-]{3,24}$/.test(h)) return null;
  if (RESERVED_HANDLES.has(h)) return null;
  return h;
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPasscode(passcode, saltHex = null) {
  const secret = String(passcode || '');
  if (secret.length < 4) {
    throw new Error('Passcode must be at least 4 characters');
  }
  const salt = saltHex || toHex(crypto.getRandomValues(new Uint8Array(16)));
  const data = new TextEncoder().encode(`${salt}:${secret}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return `${salt}:${toHex(digest)}`;
}

export async function verifyPasscode(passcode, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [saltHex, expectedHex] = stored.split(':');
  const computed = await hashPasscode(passcode, saltHex);
  const actualHex = computed.split(':')[1] || '';
  if (actualHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}
