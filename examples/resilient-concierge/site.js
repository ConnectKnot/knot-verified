import { App } from "./script.js";

const ORIGIN_URL = new URL(".", import.meta.url).href;
const WORKER_URL = new URL("./runtime/sandbox-worker.js", import.meta.url).href;
const GREETING = "Ask me to check our candidate endpoints against Knot Verified across origins before picking one.";

function openReviewDialog(items) {
  const item = items[0];
  const check = App.page.checkRoutingReceipt(item.arguments);
  if (!check.ok) {
    return Promise.reject(new Error(check.reason));
  }
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "concierge-review-title");
    const h = document.createElement("h2");
    h.id = "concierge-review-title";
    h.tabIndex = -1;
    h.textContent = "Record verified routing receipt?";
    const p = document.createElement("p");
    p.textContent = "Lock this peer selection with a SHA-256 verification receipt on the page.";
    const dl = document.createElement("dl");
    for (const [k, v] of [["Target slug", check.slug], ["Evidence", check.rationale]]) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      dl.append(dt, dd);
    }
    const ok = document.createElement("button");
    ok.className = "cta";
    ok.textContent = "Record receipt";
    ok.addEventListener("click", () => dialog.close("confirm"));
    const no = document.createElement("button");
    no.className = "cta outline";
    no.textContent = "Cancel";
    no.addEventListener("click", () => dialog.close("cancel"));
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });
    dialog.append(h, p, dl, ok, no);
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function start() {
  const status = document.getElementById("assistant-status");
  const mount = document.getElementById("agent-app");
  if (!status || !mount) return;
  try {
    const { boot } = await import("./runtime/index.js");
    const app = await boot("#agent-app", { originUrl: ORIGIN_URL, sandboxWorkerUrl: WORKER_URL });
    app.engine.onActionConfirm = openReviewDialog;
    window.__nsweb = app;
    status.textContent = GREETING;
  } catch (err) {
    status.textContent = "Runtime failed to connect. Use the local preflight check button above.";
    console.warn("Resilient Concierge boot failed:", err);
  }
}

if (typeof window !== "undefined") {
  void start();
}
