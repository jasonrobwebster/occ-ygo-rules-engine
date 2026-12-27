// SHA-256, as FIPS 180-4 writes it. A browser gives a worker in a sandboxed frame no `crypto.subtle`, so the program has
// its own and checks its files the same way wherever it runs.

/** The first 32 bits of the fractional parts of the roots of the first primes: 64 cube roots, and 8 square roots. */
function constants() {
  const primes = [];
  for (let n = 2; primes.length < 64; n += 1)
    if (primes.every((prime) => n % prime !== 0)) primes.push(n);
  const bits = (root) => ((root - Math.floor(root)) * 2 ** 32) | 0;
  return {
    K: Int32Array.from(primes, (prime) => bits(Math.cbrt(prime))),
    START: primes.slice(0, 8).map((prime) => bits(Math.sqrt(prime))),
  };
}
const { K, START } = constants();
const BLOCK = 64;

/** The hash of some bytes, as 64 hex digits. */
export function sha256(bytes) {
  // The message, a 1 bit, zeros, and its length in bits in the last eight bytes.
  const whole = bytes.length - (bytes.length % BLOCK);
  const rest = bytes.length - whole;
  const tail = new Uint8Array(rest + 9 > BLOCK ? 2 * BLOCK : BLOCK);
  tail.set(bytes.subarray(whole));
  tail[rest] = 0x80;
  const ends = new DataView(tail.buffer);
  ends.setUint32(tail.length - 8, Math.floor(bytes.length / 2 ** 29));
  ends.setUint32(tail.length - 4, (bytes.length * 8) >>> 0);

  const state = Int32Array.from(START);
  const words = new Int32Array(64);
  const take = (view) => {
    for (let at = 0; at < view.byteLength; at += BLOCK) {
      for (let i = 0; i < 16; i += 1) words[i] = view.getInt32(at + i * 4);
      round(state, words);
    }
  };
  take(new DataView(bytes.buffer, bytes.byteOffset, whole));
  take(ends);
  return [...state]
    .map((word) => (word >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

function round(state, w) {
  for (let i = 16; i < 64; i += 1) {
    const x = w[i - 15];
    const y = w[i - 2];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i += 1) {
    const s1 =
      ((e >>> 6) | (e << 26)) ^
      ((e >>> 11) | (e << 21)) ^
      ((e >>> 25) | (e << 7));
    const one = (h + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const s0 =
      ((a >>> 2) | (a << 30)) ^
      ((a >>> 13) | (a << 19)) ^
      ((a >>> 22) | (a << 10));
    const two = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + one) | 0;
    d = c;
    c = b;
    b = a;
    a = (one + two) | 0;
  }
  [a, b, c, d, e, f, g, h].forEach((word, i) => (state[i] += word));
}
