import { createContext } from "react";

export const EdgeLabelContext = createContext<ReadonlyMap<string, number>>(new Map());
