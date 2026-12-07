// Pure helpers for the Add members dialog.

export interface Person { id: number; display_name: string; email: string; member: boolean }

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export function isEmail(text: string): boolean {
  return EMAIL.test(text.trim());
}

/** Emails typed or pasted together, split on commas, semicolons, or spaces. */
export function splitEmails(text: string): string[] {
  return text.split(/[\s,;]+/).map(part => part.trim()).filter(Boolean);
}

export function addButtonLabel(count: number): string {
  if (count <= 0) return "Add members";
  return `Add ${count} ${count === 1 ? "member" : "members"}`;
}

/** True when the typed text is a full email that no listed person uses. */
export function unknownEmail(query: string, people: Person[]): string | null {
  const email = query.trim();
  if (!isEmail(email)) return null;
  const lower = email.toLowerCase();
  return people.some(person => person.email.toLowerCase() === lower) ? null : email;
}

export function initialsOf(name: string): string {
  const letters = name.split(/\s+/).map(word => [...word].find(ch => /[\p{L}\p{N}]/u.test(ch)) ?? "").filter(Boolean);
  return letters.slice(0, 2).join("").toUpperCase() || "?";
}

/** Projects whose names contain every word of the query, ignoring case. */
export function matchesQuery(name: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = name.toLowerCase();
  return words.every(word => lower.includes(word));
}
