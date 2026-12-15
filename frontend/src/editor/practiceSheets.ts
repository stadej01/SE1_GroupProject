import { lessons, lessonStart } from "./syntaxGuide";

interface PracticeState {
  lesson: number;
  sheets: Record<number, string>;
  completed: number[];
}

type StorageAccess = () => Pick<Storage, "getItem" | "setItem">;
const validLesson = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < lessons.length;

export function practiceSheets(userId: string, storage: StorageAccess) {
  const key = "dialogue-tutorial.v1." + userId;
  const state: PracticeState = { lesson: 0, sheets: {}, completed: [] };
  try {
    const saved = JSON.parse(storage().getItem(key) ?? "null");
    if (saved && validLesson(saved.lesson)) {
      state.lesson = saved.lesson;
      for (const index of lessons.keys()) {
        if (typeof saved.sheets?.[index] === "string") state.sheets[index] = saved.sheets[index];
      }
      if (Array.isArray(saved.completed)) state.completed = saved.completed.filter(validLesson);
    }
  } catch { /* Missing or unavailable storage starts a fresh visit. */ }

  function persist() {
    try { storage().setItem(key, JSON.stringify(state)); }
    catch { /* Keep the in-memory sheets when browser storage is unavailable. */ }
  }
  return {
    get index() { return state.lesson; },
    get text() { return state.sheets[state.lesson] ?? lessonStart(state.lesson); },
    get completed() { return state.completed; },
    write(text: string) { state.sheets[state.lesson] = text; persist(); },
    open(index: number) { state.lesson = index; persist(); },
    complete() {
      if (!state.completed.includes(state.lesson)) { state.completed.push(state.lesson); persist(); }
    },
  };
}

export type PracticeSheets = ReturnType<typeof practiceSheets>;
