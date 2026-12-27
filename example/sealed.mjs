// Starts the program in a sandboxed frame that may reach no network and has no storage, and hands it its files. What it
// gives stands in for the worker, so whoever talks to the program needn't know which of the two it is.

const HASH = "[0-9a-f]{64}";
/** The names a file may have. Nothing else that the program says becomes a part of an address. */
const FILE = new RegExp(
  `^(?:(?:cards/|index/|release\\.|shared\\.)${HASH}\\.json|engine\\.${HASH}\\.wasm)$`,
);

/**
 * - `page` is the frame page's address: test/browser/sealed.html, or one like it;
 * - `folder` is where the files lie, and `worker` the worker file's name.
 */
export async function openSealed({ page, folder, worker }) {
  const get = async (name) => {
    const response = await fetch(`${folder}/${name}`);
    return response.ok ? await response.arrayBuffer() : null;
  };
  const code = new TextDecoder().decode(await get(worker));
  const frame = document.createElement("iframe");
  frame.sandbox.add("allow-scripts");
  frame.hidden = true;
  frame.src = page;
  const loaded = new Promise((done) => frame.addEventListener("load", done));
  document.body.append(frame);
  await loaded;

  const { port1, port2 } = new MessageChannel();
  const events = new EventTarget();
  port1.onmessage = async ({ data }) => {
    if (data.gone)
      return events.dispatchEvent(new ErrorEvent("error", { message: "gone" }));
    if (data.t !== "want")
      return events.dispatchEvent(new MessageEvent("message", { data }));
    const { name } = data;
    const bytes = FILE.test(name) ? await get(name) : null;
    port1.postMessage({ t: "file", name, bytes });
  };
  // A sandboxed frame has no origin to name.
  frame.contentWindow.postMessage({ code, name: worker }, "*", [port2]);
  return {
    addEventListener: (kind, listener) =>
      events.addEventListener(kind, listener),
    postMessage: (message) => port1.postMessage(message),
    terminate() {
      port1.close();
      frame.remove();
    },
  };
}
