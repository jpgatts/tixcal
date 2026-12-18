/** Trims and deduplicates e-mail addresses case-insensitively, preserving first-seen casing. */
export function dedupeEmails(addresses: readonly string[]): string[] {
  const seen = new Set<string>();
  return addresses.flatMap((raw) => {
    const email = raw.trim();
    const key = email.toLowerCase();
    if (email === '' || seen.has(key)) return [];
    seen.add(key);
    return [email];
  });
}
