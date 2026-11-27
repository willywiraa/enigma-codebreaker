// Coded comments: written in the game and posted to the day's Reddit thread,
// enciphered on that day's key. Only players who have finished the intercept
// can read them in the game; everyone else sees the cipher.
//
// The cipher keeps the message's word breaks, the way newspaper cryptograms
// do, so it deciphers back to the exact words. (Enigma isn't a letter-for-
// letter substitution, so word lengths don't help anyone read it without the key.)
import { Enigma, type EnigmaKey } from './enigma';

/** Most letters a coded comment may carry. */
export const MAX_CODED = 120;
const MARK = 'Coded on the key of Intercept No.';

/** A message as words of capital letters only (no digits or punctuation), at most MAX_CODED letters. */
export function toWords(text: string) {
  const words: string[] = [];
  let left = MAX_CODED;
  for (const raw of text.toUpperCase().split(/\s+/)) {
    const w = raw.replace(/[^A-Z]/g, '').slice(0, left);
    if (!w) continue;
    words.push(w);
    left -= w.length;
    if (left <= 0) break;
  }
  return words;
}

/** Re-splits a run of letters into words of the given lengths. */
function resplit(letters: string, lengths: number[]) {
  const out: string[] = [];
  let i = 0;
  for (const n of lengths) {
    out.push(letters.slice(i, i + n));
    i += n;
  }
  return out.join(' ');
}

/** Enciphers a message on a key, keeping its word breaks. */
export function encipher(text: string, key: EnigmaKey) {
  const words = toWords(text);
  return resplit(new Enigma(key).run(words.join('')), words.map((w) => w.length));
}

/** Deciphers a coded message back into its words. */
export function decipher(groups: string, key: EnigmaKey) {
  const words = groups.trim().split(/\s+/).filter(Boolean);
  return resplit(new Enigma(key).run(words.join('')), words.map((w) => w.length));
}

/** The Markdown comment body posted to Reddit. */
export function formatCodedComment(day: number, groups: string) {
  return `${MARK} ${day + 1}:\n\n\`${groups}\`\n\n^(Break the intercept in this post to read it.)`;
}

/** The day and cipher of a coded comment, or null if it isn't one. */
export function parseCodedComment(body: string): { day: number; groups: string } | null {
  const m = body.match(/Coded on the key of Intercept No\. (\d+):\s*`([A-Z ]{1,240})`/);
  if (!m) return null;
  return { day: Number(m[1]) - 1, groups: m[2]!.trim() };
}
