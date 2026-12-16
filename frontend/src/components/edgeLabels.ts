import { createContext } from "react";
import type { LabelPlacement } from "../graph/labels";

export const EdgeLabelContext = createContext<ReadonlyMap<string, LabelPlacement>>(new Map());
