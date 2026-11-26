import { createContext } from "react";

/** Fraction along each connector where its label is drawn. */
export const EdgeLabelContext = createContext<ReadonlyMap<string, number>>(new Map());
