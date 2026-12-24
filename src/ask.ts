import type { ReplyTo, Request } from "./background.ts";

export type Ask = <R extends Request>(req: R) => Promise<ReplyTo<R>>;

// sendMessage throws right away, not in its promise, once an extension update cut this script off.
export const ask: Ask = async (req: Request) => {
  try {
    return await chrome.runtime.sendMessage(req);
  } catch (e) {
    return { kind: "failed", error: String(e) };
  }
};
