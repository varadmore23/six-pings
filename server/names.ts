const MIN = 2;
const MAX = 16;
const ALLOWED = /^[\p{L}\p{M}\p{N} ._'’-]+$/u;

/** Refused anywhere in a name, even spelled with digits or dots. */
const ANYWHERE = ["fuck", "nigger", "nigga", "faggot", "hitler", "kike", "whore"];
/** Refused only as a word of their own, because ordinary names contain them. */
const AS_WORD = ["cunt", "shit", "fag", "rape", "rapist", "slut", "nazi", "chink", "spic", "paki", "coon", "dyke", "tranny", "retard", "porn", "cock", "dick", "twat", "wank"];
const DIGITS: Record<string, string> = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };

/** What a name comes down to when capitals, accents, spaces and dots are ignored. */
export const fold = (name: string): string =>
  name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** The name as it will be shown, or null when it cannot be used. */
export function tidyName(text: string): string | null {
  const name = text.normalize("NFKC").trim().replace(/\s+/g, " ");
  const length = [...name].length;
  if (length < MIN || length > MAX || !ALLOWED.test(name) || !/\p{L}/u.test(name)) return null;
  if ([...fold(name)].length < MIN) return null;
  const plain = (s: string) => fold(s).replace(/[013457]/g, (d) => DIGITS[d]!);
  const words = [plain(name), ...name.split(/[ ._'’-]+/).map(plain)];
  if (ANYWHERE.some((bad) => words[0]!.includes(bad)) || AS_WORD.some((bad) => words.includes(bad))) return null;
  return name;
}
