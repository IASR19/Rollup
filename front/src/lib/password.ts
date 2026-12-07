/** Same rule as the API: at least 8 characters, with letters and digits. */
export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
export const PASSWORD_HINT = 'Mínimo de 8 caracteres, com letras e números.';
export const PASSWORD_WEAK = 'A senha precisa de ao menos 8 caracteres, com letras e números.';

// No look-alike characters (0/O, 1/l/I): the password is read and typed by a person.
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

/** Uniform random integer in [0, max) (rejection sampling avoids the modulo bias). */
function randomInt(max: number): number {
  const n = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  do crypto.getRandomValues(n);
  while (n[0] >= limit);
  return n[0] % max;
}

const pick = (alphabet: string) => alphabet[randomInt(alphabet.length)];

/** Random password the admin hands over (12 characters, letters and digits). */
export function generatePassword(length = 12): string {
  const chars = [pick(LETTERS), pick(DIGITS)];
  while (chars.length < length) chars.push(pick(LETTERS + DIGITS));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
