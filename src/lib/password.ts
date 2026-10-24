// Lowercase letters and digits without look-alikes (0/o, 1/l/i): easy to type on a tablet.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const LENGTH = 16;
// Bytes at or above this would bias the modulo; they are drawn again.
const LIMIT = 256 - (256 % ALPHABET.length);

/** A random password such as "k7mp-x3qa-9fhd-t2wn" (16 symbols, about 79 bits). */
export function generatePassword(): string {
  const symbols: string[] = [];
  while (symbols.length < LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH))) {
      if (byte < LIMIT && symbols.length < LENGTH) {
        symbols.push(ALPHABET.charAt(byte % ALPHABET.length));
      }
    }
  }
  return [0, 4, 8, 12].map((start) => symbols.slice(start, start + 4).join("")).join("-");
}
