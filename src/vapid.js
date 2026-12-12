function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function generateVapidKeys() {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );

  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  const jwkPriv = await crypto.subtle.exportKey('jwk', keyPair.privateKey);

  if (rawPub.length !== 65 || !jwkPriv.d) {
    throw new Error('Failed to export valid P-256 VAPID keypair');
  }

  return {
    publicKey: bytesToBase64Url(rawPub),
    privateKey: jwkPriv.d,
  };
}
