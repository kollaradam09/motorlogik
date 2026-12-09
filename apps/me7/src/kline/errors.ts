// Turns what went wrong on the K-line into a title and what to do about it, in plain language.
// Errors cross to the page as "ME7AI|" + JSON so the page can show both parts.

import { NegativeResponse } from "./kwp.js";
import { KlineTimeout } from "./transport.js";

export type Op = "connect" | "read" | "write" | "diag";
export interface Explained { code: string; title: string; detail: string }

const SLOWER = "Try again at a slower line speed. If it keeps happening, check the cable is pushed fully into the OBD port and the battery is above 12 V.";

export function explain(e: unknown, op: Op): Explained {
  const msg = (e as Error)?.message ?? String(e);
  const after = op === "read" ? " Nothing was saved." : op === "write" ? " " : "";
  const x = (code: string, title: string, detail: string): Explained => ({ code, title, detail: (detail + after).trim() });

  if ((e as Error)?.name === "ReadAborted") return x("cancelled", "Read cancelled", "Switch the ignition off for 10 seconds before trying again.");
  if (e instanceof NegativeResponse) {
    switch (e.code) {
      case 0x36: case 0x37:
        return x("locked", "Logins are locked out", "The ECU refuses logins for about 10 minutes after wrong keys. Leave the ignition on, wait 10 minutes, then try once.");
      case 0x35:
        return x("bad-key", "The ECU refused the login key", "This ECU may use a different login than ME7 AI knows. Don't retry repeatedly: three refusals lock it out. Save the connection log and report it.");
      case 0x33:
        return x("denied", "The ECU didn't allow it", "It wants a login first and didn't accept one. Switch the ignition off for 10 seconds and try again.");
      case 0x22:
        if (e.service === 0x10) return x("no-programming", "The ECU won't open programming mode", "The engine must be off. On a bench ECU, NefMoto notes programming mode may also need +12 V on pin 121.");
        return x("conditions", "The ECU says conditions aren't right", "Engine off, ignition on, nothing else connected to the OBD port.");
      case 0x11: case 0x12: case 0x31: case 0x80:
        return x("unsupported", "The ECU doesn't support this request", `It refused service ${e.service.toString(16).toUpperCase()} (${e.message.replace(/^.*: /, "")}). It may not be an ME7.5, or it runs software ME7 AI doesn't know.`);
      default:
        return x("refused", "The ECU refused a request", e.message);
    }
  }
  if (/didn't answer the wake-up/.test(msg))
    return x("no-wake", "The ECU didn't wake up", "Check the ignition is on and the cable is in the OBD port, and that the right port is picked. On a bench ECU, check its power, ground and K-line wires.");
  if (/Couldn't open|Access denied|in use|EBUSY|Opening COM/i.test(msg))
    return x("port-busy", "The cable's port couldn't be opened", "Another program may be using it: close VCDS, NefMoto or ME7Logger, unplug and replug the cable, and try again.");
  if (/File not found|not open|disconnected|ENOENT|cannot find/i.test(msg))
    return x("port-gone", "The cable disconnected", "Plug it back in, check it shows up under Connect through, and start again.");
  if (/own bytes|echoed/.test(msg))
    return x("echo", "The K-line isn't working right", "ME7 AI didn't hear its own bytes back cleanly. The cable may not be a KKL cable, or another tester is plugged in at the same time.");
  if (/sync byte|address inverted|key bytes/i.test(msg))
    return x("bad-init", "The ECU answered the wake-up oddly", `${msg} Switch the ignition off for 10 seconds and try again.`);
  if (e instanceof KlineTimeout || /Timed out/.test(msg))
    return x("timeout", op === "read" ? "The ECU stopped answering mid-read" : "The ECU stopped answering", SLOWER);
  if (/Bad checksum|Unexpected reply|more than asked/.test(msg))
    return x("noise", "The data came back garbled", SLOWER);
  if (/EACCES|EPERM|ENOSPC|EROFS/.test(msg))
    return x("disk", "Couldn't save the file", `${msg}. Pick another reads folder, or free some disk space.`);
  return x("other", "Something went wrong", msg);
}

/** Wraps an explained error for IPC. */
export function explainedError(e: unknown, op: Op): Error {
  return new Error("ME7AI|" + JSON.stringify(explain(e, op)));
}
