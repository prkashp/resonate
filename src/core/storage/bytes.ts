/** Compact storage for byte arrays inside JSON. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Returns null if the text is not valid base64 or is not exactly `length` bytes. */
export function base64ToBytes(text: string, length: number): Uint8Array | null {
  try {
    const binary = atob(text);
    if (binary.length !== length) return null;
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
