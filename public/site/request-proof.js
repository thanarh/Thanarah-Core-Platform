// Bound browser work and yield between batches. Never send the subject to a third party.
export async function requestProof(subject) {
  const stamp = Date.now();
  const encoder = new TextEncoder();
  for (let start = 0; start < 65536; start += 64) {
    const batch = await Promise.all(
      Array.from({ length: 64 }, async (_, offset) => {
        const proof = `${stamp}:${start + offset}`;
        const bytes = new Uint8Array(
          await crypto.subtle.digest('SHA-256', encoder.encode(`${subject}:${proof}`)),
        );
        return bytes[0] === 0 && bytes[1] < 16 ? proof : null;
      }),
    );
    const match = batch.find(Boolean);
    if (match) return match;
  }
  throw new Error('Request verification failed');
}
