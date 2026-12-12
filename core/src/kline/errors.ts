// Turns what went wrong on the K-line into a title and what to do about it, in plain language.
// Errors cross to the page as "@@ENV@@|" + JSON so the page can show both parts.

import { NegativeResponse } from "./kwp.js";
import { KlineTimeout } from "./transport.js";

// @@if me7@@
export type Op = "connect" | "read" | "write" | "diag";
// @@else@@
export type Op = "connect" | "diag";
// @@end@@
export interface Explained { code: string; title: string; detail: string }

// @@if me7@@
const SLOWER = "Try again at a slower line speed. If it keeps happening, check the cable is pushed fully into the OBD port and the battery is above 12 V.";
// @@else@@
const SLOWER = "Try again. If it keeps happening, check the cable is pushed fully into the OBD port and the battery is above 12 V.";
const KW1281 = "@@KW1281@@";
// @@end@@

// @@if me7@@
export function explain(e: unknown, op: Op): Explained {
// @@else@@
export function explain(e: unknown, _op: Op): Explained {
// @@end@@
  const msg = (e as Error)?.message ?? String(e);
  // @@if me7@@
  const after = op === "read" ? " Nothing was saved." : op === "write" ? " " : "";
  const x = (code: string, title: string, detail: string): Explained => ({ code, title, detail: (detail + after).trim() });
  // @@else@@
  const x = (code: string, title: string, detail: string): Explained => ({ code, title, detail: detail.trim() });
  // @@end@@

  // @@if me7@@
  if ((e as Error)?.name === "ReadAborted") return x("cancelled", "Read cancelled", "Switch the ignition off for 10 seconds before trying again.");
  // @@end@@
  if (e instanceof NegativeResponse) {
    switch (e.code) {
      // @@if me7@@
      case 0x36: case 0x37:
        return x("locked", "Logins are locked out", "The ECU refuses logins for about 10 minutes after wrong keys. Leave the ignition on, wait 10 minutes, then try once.");
      case 0x35:
        return x("bad-key", "The ECU refused the login key", "This ECU may use a different login than @@NAME@@ knows. Don't retry repeatedly: three refusals lock it out. Save the connection log and report it.");
      case 0x33:
        return x("denied", "The ECU didn't allow it", "It wants a login first and didn't accept one. Switch the ignition off for 10 seconds and try again.");
      // @@end@@
      case 0x22:
        // @@if me7@@
        if (e.service === 0x10) return x("no-programming", "The ECU won't open programming mode", "The engine must be off. On a bench ECU, NefMoto notes programming mode may also need +12 V on pin 121.");
        // @@end@@
        return x("conditions", "The ECU says conditions aren't right", "Engine off, ignition on, nothing else connected to the OBD port.");
      case 0x11: case 0x12: case 0x31: case 0x80:
        // @@if me7@@
        return x("unsupported", "The ECU doesn't support this request", `It refused service ${e.service.toString(16).toUpperCase()} (${e.message.replace(/^.*: /, "")}). It may not be an ME7.5, or it runs software @@NAME@@ doesn't know.`);
        // @@else@@
        return x("unsupported", "The ECU doesn't support this request", `It refused service ${e.service.toString(16).toUpperCase()} (${e.message.replace(/^.*: /, "")}). @@NAME@@'s diagnosis isn't tested on @@ECUS@@ yet, so this ECU may expect it differently.`);
        // @@end@@
      default:
        return x("refused", "The ECU refused a request", e.message);
    }
  }
  if (/didn't answer the wake-up/.test(msg))
    // @@if me7@@
    return x("no-wake", "The ECU didn't wake up", "Check the ignition is on and the cable is in the OBD port, and that the right port is picked. On a bench ECU, check its power, ground and K-line wires.");
    // @@else@@
    return x("no-wake", "The ECU didn't wake up", `Check the ignition is on and the cable is in the OBD port, and that the right port is picked. On a bench ECU, check its power, ground and K-line wires. ${KW1281}`);
    // @@end@@
  if (/Couldn't open|Access denied|in use|EBUSY|Opening COM/i.test(msg))
    // @@if me7@@
    return x("port-busy", "The cable's port couldn't be opened", "Another program may be using it: close VCDS, NefMoto or ME7Logger, unplug and replug the cable, and try again.");
    // @@else@@
    return x("port-busy", "The cable's port couldn't be opened", "Another program may be using it: close VCDS or other diagnostic software, unplug and replug the cable, and try again.");
    // @@end@@
  if (/File not found|not open|disconnected|ENOENT|cannot find/i.test(msg))
    return x("port-gone", "The cable disconnected", "Plug it back in, check it shows up under Connect through, and start again.");
  if (/own bytes|echoed/.test(msg))
    return x("echo", "The K-line isn't working right", "@@NAME@@ didn't hear its own bytes back cleanly. The cable may not be a KKL cable, or another tester is plugged in at the same time.");
  if (/sync byte|address inverted|key bytes/i.test(msg))
    // @@if me7@@
    return x("bad-init", "The ECU answered the wake-up oddly", `${msg} Switch the ignition off for 10 seconds and try again.`);
    // @@else@@
    return x("bad-init", "The ECU answered the wake-up oddly", `${msg} Switch the ignition off for 10 seconds and try again. ${KW1281}`);
    // @@end@@
  if (e instanceof KlineTimeout || /Timed out/.test(msg))
    // @@if me7@@
    return x("timeout", op === "read" ? "The ECU stopped answering mid-read" : "The ECU stopped answering", SLOWER);
    // @@else@@
    return x("timeout", "The ECU stopped answering", SLOWER);
    // @@end@@
  if (/Bad checksum|Unexpected reply|more than asked/.test(msg))
  // @@if me7@@
    return x("noise", "The data came back garbled", SLOWER);
  if (/EACCES|EPERM|ENOSPC|EROFS/.test(msg))
    return x("disk", "Couldn't save the file", `${msg}. Pick another reads folder, or free some disk space.`);
  // @@else@@
    return x("noise", "The data came back garbled", `${SLOWER} ${KW1281}`);
  // @@end@@
  return x("other", "Something went wrong", msg);
}

/** Wraps an explained error for IPC. */
export function explainedError(e: unknown, op: Op): Error {
  return new Error("@@ENV@@|" + JSON.stringify(explain(e, op)));
}
