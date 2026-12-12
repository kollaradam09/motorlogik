// Turns what went wrong on the K-line into a title and what to do about it, in plain language.
// Errors cross to the page as "MOTRONICAI|" + JSON so the page can show both parts.

import { NegativeResponse } from "./kwp.js";
import { KlineTimeout } from "./transport.js";

export type Op = "connect" | "diag";
export interface Explained { code: string; title: string; detail: string }

const SLOWER = "Try again. If it keeps happening, check the cable is pushed fully into the OBD port and the battery is above 12 V.";
const KW1281 = "Only KWP2000 is supported on the K-line so far, and it isn't tested on M3.8 or M5 ECUs yet: many older VAG ECUs talk KW1281 instead, which isn't supported.";

export function explain(e: unknown, _op: Op): Explained {
  const msg = (e as Error)?.message ?? String(e);
  const x = (code: string, title: string, detail: string): Explained => ({ code, title, detail: detail.trim() });

  if (e instanceof NegativeResponse) {
    switch (e.code) {
      case 0x22:
        return x("conditions", "The ECU says conditions aren't right", "Engine off, ignition on, nothing else connected to the OBD port.");
      case 0x11: case 0x12: case 0x31: case 0x80:
        return x("unsupported", "The ECU doesn't support this request", `It refused service ${e.service.toString(16).toUpperCase()} (${e.message.replace(/^.*: /, "")}). Motronic AI's diagnosis isn't tested on M3.8 or M5 yet, so this ECU may expect it differently.`);
      default:
        return x("refused", "The ECU refused a request", e.message);
    }
  }
  if (/didn't answer the wake-up/.test(msg))
    return x("no-wake", "The ECU didn't wake up", `Check the ignition is on and the cable is in the OBD port, and that the right port is picked. On a bench ECU, check its power, ground and K-line wires. ${KW1281}`);
  if (/Couldn't open|Access denied|in use|EBUSY|Opening COM/i.test(msg))
    return x("port-busy", "The cable's port couldn't be opened", "Another program may be using it: close VCDS or other diagnostic software, unplug and replug the cable, and try again.");
  if (/File not found|not open|disconnected|ENOENT|cannot find/i.test(msg))
    return x("port-gone", "The cable disconnected", "Plug it back in, check it shows up under Connect through, and start again.");
  if (/own bytes|echoed/.test(msg))
    return x("echo", "The K-line isn't working right", "Motronic AI didn't hear its own bytes back cleanly. The cable may not be a KKL cable, or another tester is plugged in at the same time.");
  if (/sync byte|address inverted|key bytes/i.test(msg))
    return x("bad-init", "The ECU answered the wake-up oddly", `${msg} Switch the ignition off for 10 seconds and try again. ${KW1281}`);
  if (e instanceof KlineTimeout || /Timed out/.test(msg))
    return x("timeout", "The ECU stopped answering", SLOWER);
  if (/Bad checksum|Unexpected reply|more than asked/.test(msg))
    return x("noise", "The data came back garbled", `${SLOWER} ${KW1281}`);
  return x("other", "Something went wrong", msg);
}

/** Wraps an explained error for IPC. */
export function explainedError(e: unknown, op: Op): Error {
  return new Error("MOTRONICAI|" + JSON.stringify(explain(e, op)));
}
