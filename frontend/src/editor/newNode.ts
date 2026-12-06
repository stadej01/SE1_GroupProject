// Checks for the New node and Connect dialogs. The Markdown syntax decides the rules.

export interface NewNodeValues { id: string; speaker: string; line: string }

export function validateNewNode(values: NewNodeValues, existingIds: Iterable<string>): Partial<Record<keyof NewNodeValues, string>> {
  const errors: Partial<Record<keyof NewNodeValues, string>> = {};
  const id = values.id.trim();
  if (!id) errors.id = "Enter a node ID.";
  else if (!/^\w+$/.test(id)) errors.id = "Use only letters, numbers, and underscores.";
  else if ([...existingIds].includes(id)) errors.id = `${id} is already used. Choose another ID.`;
  if (!/^\w[\w ]*$/.test(values.speaker.trim())) {
    errors.speaker = "Enter a speaker name using letters, numbers, spaces, or underscores.";
  }
  if (!values.line.trim()) errors.line = "Enter the first line of dialogue.";
  return errors;
}

export function validateChoiceText(kind: string, label: string): string {
  if (kind !== "choice") return "";
  if (!label.trim()) return "Enter the text the player chooses.";
  if (label.includes('"')) return "Leave out quotation marks.";
  return "";
}
