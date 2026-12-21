// Real client-side cryptography via Web Crypto API
// - SHA-256 for family verification code hashing
// - AES-GCM-256 with PBKDF2 key derivation for E2E encrypted family group chat

const PBKDF2_ITERATIONS = 100000;
const CHAT_SALT = 'sanak-keluarga-e2e-salt-v1';

function bufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input.trim());
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function deriveChatKey(passphrase: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode(CHAT_SALT),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptMessage(
  plaintext: string,
  passphrase: string
): Promise<{ ciphertext: string; iv: string; keyHint: string }> {
  const key = await deriveChatKey(passphrase);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const hashHex = await sha256Hex(passphrase.trim());
  return {
    ciphertext: bufferToBase64(encrypted),
    iv: bufferToBase64(iv),
    keyHint: hashHex.slice(0, 8),
  };
}

export async function decryptMessage(
  ciphertext: string,
  ivBase64: string,
  passphrase: string
): Promise<string | null> {
  try {
    const key = await deriveChatKey(passphrase);
    const iv = base64ToBytes(ivBase64);
    const data = base64ToBytes(ciphertext);
    const ivCopy = new Uint8Array(iv.length);
    ivCopy.set(iv);
    const dataCopy = new Uint8Array(data.length);
    dataCopy.set(data);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivCopy },
      key,
      dataCopy
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    return null;
  }
}
