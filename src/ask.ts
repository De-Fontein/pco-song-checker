import type {
  PlanCheckReply,
  PlanCheckRequest,
  PlanReply,
  PlanRequest,
  Reply,
  Request,
  SettingsReply,
  SettingsRequest,
} from "./background.ts";

// The plan's requests and the settings request have their own replies, so a caller handles only the kinds it can get.
export type Ask = {
  (req: PlanRequest): Promise<PlanReply>;
  (req: PlanCheckRequest): Promise<PlanCheckReply>;
  (req: SettingsRequest): Promise<SettingsReply>;
  (
    req: Exclude<Request, PlanRequest | PlanCheckRequest | SettingsRequest>,
  ): Promise<Reply>;
};

// sendMessage throws right away, not in its promise, once an extension update cut this script off.
export const ask: Ask = async (req: Request) => {
  try {
    return await chrome.runtime.sendMessage(req);
  } catch (e) {
    return { kind: "failed", error: String(e) };
  }
};

// Opens the sign-in window; the reason when it fails, for example because the user closed it.
export async function signInError(): Promise<string | null> {
  const res = await ask({ type: "signIn" });
  return res.kind === "failed" ? res.error : null;
}
