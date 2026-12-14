import { UnavailableCallAdapter, type CallClientAdapter } from "./adapter";
import { TelnyxBrowserAdapter } from "./telnyx";

// Disabled in every normal build. The private pilot must also receive a
// server-issued provider session and an authorized start instruction.
export function resolveCallAdapter(): CallClientAdapter {
  return process.env.NEXT_PUBLIC_TELNYX_PILOT === "1"
    ? new TelnyxBrowserAdapter()
    : new UnavailableCallAdapter();
}
