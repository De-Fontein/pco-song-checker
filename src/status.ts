import type { Status } from "./rules/types.ts";

export const rank: Record<Status, number> = {
  pass: 0,
  info: 1,
  warning: 2,
  error: 3,
};
