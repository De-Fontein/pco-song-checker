import { ask } from "./ask.ts";
import { msg } from "./ui.ts";

// Opens the sign-in window; the reason when it fails, for example because the user closed it.
export async function signInError(): Promise<string | null> {
  const res = await ask({ type: "signIn" });
  return res.kind === "failed" ? res.error : null;
}

// For a check button that says "Sign in": whether the user is signed in now.
export async function signInFrom(button: HTMLButtonElement): Promise<boolean> {
  button.disabled = true;
  const error = await signInError();
  button.disabled = false;
  // A closed sign-in window is an error too; stay signed out and keep the reason in the tooltip.
  button.title = error !== null ? msg("signInFailed", [error]) : "";
  return error === null;
}
