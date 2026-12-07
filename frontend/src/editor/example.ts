// The short sample that an empty project offers to insert. It matches the README.

export const EXAMPLE_MARKDOWN = `<!-- start: Node_Greeting -->
# Node_Greeting
<!-- category: shop, color: blue -->
Merchant: Welcome, traveler.
* "Browse the shop" -> Node_Shop

# Node_Shop
Merchant: Take your time.
<<jump: Node_Greeting>>
`;

/** Inserting never replaces text or graph edits that are waiting to be applied. */
export function canInsertExample(source: string, pendingMarkdown: string | null): boolean {
  return source.trim() === "" && pendingMarkdown === null;
}

export function lineCountLabel(count: number): string {
  return `${count} ${count === 1 ? "line" : "lines"}`;
}
