import type { ActionResult } from "@/lib/validation/shared";

/** Explains, in plain words, why sending an upload to the server failed before the server could answer. */
export function describeSendError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (/body exceeded|too large|413|payload/i.test(msg)) {
    return "This file is too big to save in one go. Download a shorter date range from the marketplace, or split the file into two smaller files and upload them one after the other.";
  }
  if (/failed to fetch|networkerror|load failed|network/i.test(msg)) {
    return "Couldn't reach ElevanX. Check that the app is still running (the terminal window where you typed npm run dev), then refresh this page and try again.";
  }
  if (/server action|was not found|failed-to-find-server-action/i.test(msg)) {
    return "The app was updated while this page was open. Refresh the page (press F5), then upload the file again.";
  }
  return `Saving failed: ${msg || "unknown error"}. Refresh the page (press F5) and try again. If it keeps failing, send a screenshot of this message and of the terminal window running npm run dev.`;
}

/** Calls a Server Action and turns a crash or a dropped request into a normal error result, so the page shows a message instead of nothing. */
export async function safeAction<T>(call: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await call();
  } catch (err) {
    console.error("[upload]", err);
    return { ok: false, error: describeSendError(err) };
  }
}
