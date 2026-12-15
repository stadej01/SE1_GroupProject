interface Sections {
  top: string[];
  nodes: Record<string, string[]>;
}

interface Lesson {
  title: string;
  paras: string[];
  chunks: [where: string, lines: string[]][];
  goals: [label: string, met: (sheet: Sections) => boolean][];
}

export interface ReferenceGroup {
  title: string;
  items: { name: string; text: string; samples: string[]; where?: "top" }[];
}

// Each row first appears in the numbered lesson. A replacement can retire an earlier row.
// When a lesson answer changes, update the matching scripts in fixtures/tutorial/ too.
const scene: [from: number, text: string, until?: number][] = [
  [2, "<!-- start: Node_Gate -->"],
  [3, "<!-- end: Node_Farewell -->"],
  [5, "[var: global integer gold = 30]"],
  [5, "[var: global boolean has_pass = false]"],
  [2, ""],
  [1, "# Node_Gate"],
  [1, "Guard: Halt. The market is open to pass holders only."],
  [6, "[if has_pass == true] <<jump: Node_Market>>"],
  [1, "Guard: A pass costs 20 gold."],
  [3, '* "I\'ll buy a pass." -> Node_Pass', 6],
  [6, '* [if gold >= 20] "I\'ll buy a pass." -> Node_Pass'],
  [7, "[effect: gold -= 20]"],
  [3, '* "Too expensive." -> Node_Farewell'],
  [3, ""],
  [3, "# Node_Pass"],
  [5, "[set: has_pass = true]"],
  [3, "Guard: Here is your pass. Keep it safe."],
  [4, "<<jump: Node_Market>>"],
  [3, ""],
  [3, "# Node_Farewell"],
  [3, "Guard: Safe travels."],
  [4, ""],
  [4, "# Node_Market"],
  [4, "Merchant: Welcome to the market! What can I get you?"],
  [7, '* [if gold >= 10] "An apple, please." -> Node_Market'],
  [7, "[effect: gold -= 10]"],
  [4, '* "Back to the gate." -> Node_Gate'],
  [4, '* "Nothing today." -> Node_Farewell'],
];

const say = /^(?!jump:\s*[\p{L}\p{N}_]+$)[\p{L}\p{N}_][\p{L}\p{N}_ ]*?:\s+\S/u;
const choice = /^\*\s*(?:\[if\s[^\]]*\]\s*)?"[^"]+"\s*->\s*[\p{L}\p{N}_]+$/u;

function count(lines: string[] = [], pattern: RegExp) {
  return lines.filter((line) => pattern.test(line)).length;
}

function after(lines: string[] = [], first: RegExp, next: RegExp) {
  return lines.some((line, i) => first.test(line) && next.test(lines[i + 1] ?? ""));
}

export const lessons: Lesson[] = [
  {
    title: "Nodes and dialogue",
    paras: [
      "A script is a set of nodes. A line that starts with # opens a node and gives it an ID.",
      "Under it, each spoken line is the speaker's name, a colon and a space, then the words.",
      "Press Parse, or Ctrl/⌘+Enter, to see the node in the graph.",
      "The graph then asks for a starting node. The next lesson adds it.",
    ],
    chunks: [
      [
        "In the Markdown box",
        [
          "# Node_Gate",
          "Guard: Halt. The market is open to pass holders only.",
          "Guard: A pass costs 20 gold.",
        ],
      ],
    ],
    goals: [
      ["A node", (s) => Object.keys(s.nodes).length >= 1],
      ["Two spoken lines in it", (s) => Object.values(s.nodes).some((n) => count(n, say) >= 2)],
    ],
  },
  {
    title: "Starting node",
    paras: [
      "A conversation begins at its starting node. One line above the first node names it.",
      "The node gets a START mark, the note above the graph goes away, and Playtest begins there. Press Playtest to read the guard's lines.",
    ],
    chunks: [["On the first line, with an empty line under it", ["<!-- start: Node_Gate -->"]]],
    goals: [
      [
        "A start line for Node_Gate above the first node",
        (s) => count(s.top, /^<!--\s*start:\s*Node_Gate\s*-->$/) >= 1,
      ],
    ],
  },
  {
    title: "Choices and an end node",
    paras: [
      "A line that starts with * is a reply the player can pick. The arrow names the node it leads to.",
      "A choice needs its target, so add the two nodes the replies point to.",
      "The conversation stops at Node_Farewell. An end line says that is intended.",
    ],
    chunks: [
      [
        "In Node_Gate, under the last line",
        ['* "I\'ll buy a pass." -> Node_Pass', '* "Too expensive." -> Node_Farewell'],
      ],
      [
        "At the end, after an empty line",
        [
          "# Node_Pass",
          "Guard: Here is your pass. Keep it safe.",
          "",
          "# Node_Farewell",
          "Guard: Safe travels.",
        ],
      ],
      ["On the second line, under the start line", ["<!-- end: Node_Farewell -->"]],
    ],
    goals: [
      ["Two choices in Node_Gate", (s) => count(s.nodes.Node_Gate, choice) >= 2],
      [
        "Node_Pass and Node_Farewell, each with a spoken line",
        (s) => count(s.nodes.Node_Pass, say) >= 1 && count(s.nodes.Node_Farewell, say) >= 1,
      ],
      ["An end line for Node_Farewell", (s) => count(s.top, /^<!--\s*end:\s*Node_Farewell\s*-->$/) >= 1],
    ],
  },
  {
    title: "Jumps",
    paras: [
      "A jump moves to another node without asking the player.",
      "The guard hands over the pass and the scene moves to the market.",
    ],
    chunks: [
      ["In Node_Pass, under the last line", ["<<jump: Node_Market>>"]],
      [
        "At the end, after an empty line",
        [
          "# Node_Market",
          "Merchant: Welcome to the market! What can I get you?",
          '* "Back to the gate." -> Node_Gate',
          '* "Nothing today." -> Node_Farewell',
        ],
      ],
    ],
    goals: [
      [
        "A jump from Node_Pass to Node_Market",
        (s) => count(s.nodes.Node_Pass, /^(?:<<jump:\s*Node_Market\s*>>|jump:\s*Node_Market)$/) >= 1,
      ],
      [
        "Node_Market with a spoken line and two choices",
        (s) => count(s.nodes.Node_Market, say) >= 1 && count(s.nodes.Node_Market, choice) >= 2,
      ],
    ],
  },
  {
    title: "Variables",
    paras: [
      "A variable holds a value the script can test and change. Declare it above the first node.",
      "A set line changes it when the dialogue reaches that line.",
    ],
    chunks: [
      [
        "Above Node_Gate, under the start and end lines",
        ["[var: global integer gold = 30]", "[var: global boolean has_pass = false]"],
      ],
      ["In Node_Pass, above the Guard's line", ["[set: has_pass = true]"]],
    ],
    goals: [
      [
        "gold and has_pass declared above the first node",
        (s) =>
          count(s.top, /^\[var:\s*global\s+integer\s+gold\s*=/) >= 1 &&
          count(s.top, /^\[var:\s*global\s+boolean\s+has_pass\s*=/) >= 1,
      ],
      [
        "Node_Pass sets has_pass to true",
        (s) => count(s.nodes.Node_Pass, /^\[set:\s*has_pass\s*=\s*true\s*\]$/) >= 1,
      ],
    ],
  },
  {
    title: "Conditions",
    paras: [
      "An if in front of a choice locks it until the condition is true. Playtest shows the locked choice and its condition.",
      "In front of a jump, the jump is taken only when the condition is true. A player who comes back with a pass goes straight to the market.",
    ],
    chunks: [
      ["In Node_Gate, under the first line", ["[if has_pass == true] <<jump: Node_Market>>"]],
      ["In Node_Gate, change the first choice", ['* [if gold >= 20] "I\'ll buy a pass." -> Node_Pass']],
    ],
    goals: [
      [
        "Node_Gate jumps to Node_Market when has_pass is true",
        (s) =>
          count(
            s.nodes.Node_Gate,
            /^\[if\s+has_pass\s*==\s*true\s*\]\s*(<<jump:\s*Node_Market\s*>>|jump:\s*Node_Market)$/,
          ) >= 1,
      ],
      [
        "The pass choice needs gold >= 20",
        (s) => count(s.nodes.Node_Gate, /^\*\s*\[if\s+gold\s*>=\s*20\s*\]\s*"[^"]+"\s*->\s*Node_Pass$/) >= 1,
      ],
    ],
  },
  {
    title: "Effects",
    paras: ["An effect on the line right after a choice subtracts from a variable when the player picks it."],
    chunks: [
      ["In Node_Gate, on the line under the first choice", ["[effect: gold -= 20]"]],
      [
        "In Node_Market, above the other choices",
        ['* [if gold >= 10] "An apple, please." -> Node_Market', "[effect: gold -= 10]"],
      ],
    ],
    goals: [
      [
        "Buying the pass takes 20 gold",
        (s) => after(s.nodes.Node_Gate, /->\s*Node_Pass$/, /^\[effect:\s*gold\s*-=\s*20\s*\]$/),
      ],
      [
        "An apple choice in Node_Market takes 10 gold",
        (s) => after(s.nodes.Node_Market, /^\*.*->\s*Node_Market$/, /^\[effect:\s*gold\s*-=\s*10\s*\]$/),
      ],
    ],
  },
];

export const reference: ReferenceGroup[] = [
  {
    title: "Basics",
    items: [
      {
        name: "Node",
        text: "Starts a node. Choices and jumps point to it by this ID, so each ID is used once.",
        samples: ["# Node_Greeting"],
      },
      {
        name: "Dialogue",
        text: "A spoken line: the speaker's name, a colon and a space, then the words.",
        samples: ["Merchant: Welcome, traveler."],
      },
      {
        name: "Choice",
        text: "A reply the player can pick. The arrow names the node it leads to.",
        samples: ['* "Browse the shop" -> Node_Shop'],
      },
      {
        name: "Jump",
        text: "Moves to another node without asking the player.",
        samples: ["<<jump: Node_Shop>>"],
      },
    ],
  },
  {
    title: "Logic",
    items: [
      {
        name: "Variable",
        text: "Declares a value the script can test and change. The type is integer, boolean or string; a string goes in double quotes. Write local in place of global inside a node for a value that resets each time the node is entered.",
        samples: ["[var: global integer gold = 50]"],
      },
      {
        name: "Set",
        text: "Changes a variable when the dialogue reaches this line.",
        samples: ["[set: gold = gold + 10]"],
      },
      {
        name: "Condition",
        text: "Goes before a choice's text or before a jump. The player can pick the choice, or the script can take the jump, only when the condition is true. Compare with ==, !=, <, <=, > and >=.",
        samples: ['* [if gold >= 50] "I\'ll buy it." -> Node_Buy', "[if gold < 50] <<jump: Node_Broke>>"],
      },
      {
        name: "Effect",
        text: "Goes on the line right after a choice. Subtracts from an integer variable when the player picks that choice.",
        samples: ["[effect: gold -= 50]"],
      },
    ],
  },
  {
    title: "Script setup",
    items: [
      {
        name: "Start and end",
        text: "Go above the first node. Start marks where a playtest begins. End marks a node that may have no choices or jumps. Starting nodes and End nodes above the graph write these lines too.",
        samples: ["<!-- start: Node_Greeting -->", "<!-- end: Node_Exit -->"],
        where: "top",
      },
      {
        name: "Category and color",
        text: "Goes under the node's heading. The color tints the node in the graph: blue, red, green or purple.",
        samples: ["<!-- category: shop, color: blue -->"],
      },
      {
        name: "Custom field",
        text: "Adds a named value to the node. It shows under Additional fields and in the export.",
        samples: ["@mood: cheerful"],
      },
      {
        name: "Note",
        text: "A comment for your team. It stays in the Markdown and is left out of the graph and the export.",
        samples: ["<!-- REVIEW: Is this line too harsh? -->"],
      },
      {
        name: "Line ID",
        text: "Goes at the end of a dialogue line or a choice to fix its ID in the export. Lines without one get an ID automatically.",
        samples: ["Merchant: Welcome back. <!-- #line:dlg_mrc_001 -->"],
      },
    ],
  },
];

function linesAtLesson(number: number) {
  return scene.filter(([from, , until = Infinity]) => from <= number && number < until);
}

export function lessonAnswer(index: number) {
  return (
    linesAtLesson(index + 1)
      .map(([, line]) => line)
      .join("\n") + "\n"
  );
}

export function lessonStart(index: number) {
  return index === 0 ? "" : lessonAnswer(index - 1);
}

export function addedLines(index: number) {
  return linesAtLesson(index + 1).flatMap(([from, text], i) => (from === index + 1 && text ? [i + 1] : []));
}

export function sections(source: string): Sections {
  const result: Sections = { top: [], nodes: Object.create(null) };
  let current = result.top;
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    const heading = /^#\s+([\p{L}\p{N}_]+)$/u.exec(line);
    if (heading) current = result.nodes[heading[1]] = [];
    else if (line) current.push(line.replace(/\s*<!--\s*#line:[\w-]+\s*-->\s*$/, ""));
  }
  return result;
}

export function lessonProgress(index: number, source: string, parsed: boolean) {
  const sheet = sections(source);
  return [
    ...lessons[index].goals.map(([label, test]) => ({ label, done: test(sheet) })),
    { label: "Parsed without errors", done: parsed },
  ];
}

// Preserve the selection's text and every existing newline, including trailing blank lines.
export function insertSnippet(source: string, sample: string, cursor: number | null, top = false) {
  let offset = 0;
  let prefix = "";
  if (!top) {
    const caret = cursor ?? source.length;
    const nextBreak = source.indexOf("\n", caret);
    offset = nextBreak < 0 ? source.length : nextBreak;
    const lineStart = source.lastIndexOf("\n", caret - 1) + 1;
    if (source.slice(lineStart, offset).trim()) prefix = "\n";
  }
  const suffix = source.slice(offset);
  const end = offset + prefix.length + sample.length;
  const text =
    source.slice(0, offset) + prefix + sample + (!top && suffix.startsWith("\n") ? "" : "\n") + suffix;
  return { text, caret: end, line: text.slice(0, end).split("\n").length };
}
