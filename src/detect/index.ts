import { detectNode } from "./node.js";
import { detectPython } from "./python.js";
import { detectGo } from "./go.js";
import type { ProjectInfo } from "../types.js";

export function detect(dir: string): ProjectInfo | undefined {
  return detectGo(dir) ?? detectNode(dir) ?? detectPython(dir);
}
