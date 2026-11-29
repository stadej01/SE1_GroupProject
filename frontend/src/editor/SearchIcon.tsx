const symbols = {
  Dialogue: "M21 14a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z",
  Choices: "M5 4v11a3 3 0 0 0 3 3h10m-4-4 4 4-4 4M5 7h13m-4-4 4 4-4 4",
  Variables: "M9 3H7c-2 0-2 2-2 4v2c0 2-1 3-3 3 2 0 3 1 3 3v2c0 2 0 4 2 4h2m6-18h2c2 0 2 2 2 4v2c0 2 1 3 3 3-2 0-3 1-3 3v2c0 2 0 4-2 4h-2",
  Nodes: "M5 5h14v14H5z", graph: "M3 3h6v6H3zM15 15h6v6h-6zM6 9v9h9",
  find: "M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0", close: "m6 6 12 12M18 6 6 18",
  up: "m6 14 6-6 6 6", down: "m6 9 6 6 6-6", refs: "M2 12h13m-5-5 5 5-5 5m9-13v16",
};

export function SearchIcon({ name }: { name: keyof typeof symbols }) {
  return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[name]} /></svg>;
}
