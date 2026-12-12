/* ---------- sections: Tune / Flash / Diagnose ---------- */
const SECS = ["tune", "flash", "diag"];
function showSec(s, init) {
 if (!SECS.includes(s)) s = "tune";
 st.sec = s;
 for (const x of SECS) $("#sec-" + x).hidden = x !== s;
 document.querySelectorAll("#tabs [data-sec]").forEach(b => b.setAttribute("aria-current", b.dataset.sec === s ? "page" : "false"));
 const want = s === "tune" ? (st.cur ? st.cur.replace(/_/g, "-") : "tune") : s;
 if (location.hash.slice(1) !== want) { try { history.replaceState(null, "", "#" + want); } catch (e) {} }
 if (s === "diag") diagInit();
 else if (s === "tune" && !init) refresh();
}
$("#tabs").addEventListener("click", e => { const b = e.target.closest("[data-sec]"); if (b) showSec(b.dataset.sec); });
/*#include diag.js*/
