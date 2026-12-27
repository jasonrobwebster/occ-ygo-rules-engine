// EDOPro's core, as the fetched ocgcore-wasm package gives it. Only this file touches the package, and only what runs a
// whole engine imports this file.
import * as ocg from "../../dist/fetched/ocgcore-wasm/dist/index.js";

/** The most memory one engine may take: 256 MB, in pages of 64 KB. */
const PAGES = 4096;

/** Starts a core from the bytes of its .wasm. */
export async function startCore(bytes) {
  const module = await WebAssembly.compile(bytes);
  const memory = new WebAssembly.Memory({ initial: 256, maximum: PAGES });
  return new Promise((done, fail) => {
    ocg
      .default({
        sync: true,
        wasmMemory: memory,
        // Given only so that the package doesn't load its own second copy of the .wasm.
        locateFile: () => "",
        instantiateWasm(imports, ready) {
          WebAssembly.instantiate(module, imports).then(
            (instance) => ready(instance, module),
            fail,
          );
          return {};
        },
      })
      .then(done, fail);
  });
}
