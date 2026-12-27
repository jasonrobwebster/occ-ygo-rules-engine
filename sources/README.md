# The sources beside this program

Copies of what the engine is built from, and of the card scripts it runs, each at the commit that [`pins.json`](../pins.json) names. They are here so that they can still be had if one of their own repositories goes away. Who wrote them, and under which licence, is in [NOTICES.md](../NOTICES.md).

| File                           | What it is                                     | Where it comes from                                                         | Commit                                     |
| ------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------ |
| `ocgcore-wasm-70003ac4.tar.gz` | The package that builds the engine for the web | [n1xx1/ocgcore-wasm](https://github.com/n1xx1/ocgcore-wasm)                 | `70003ac4ffc55c32f4061d405a926a693ee2cc6a` |
| `ygopro-core-1e3bcfd9.tar.gz`  | EDOPro's core                                  | [edo9300/ygopro-core](https://github.com/edo9300/ygopro-core)               | `1e3bcfd95560eea7bddd00ef79a13b247d9a6585` |
| `lua-6e22fedb.tar.gz`          | Lua                                            | [lua/lua](https://github.com/lua/lua)                                       | `6e22fedb74cf0c9b6656e9fce8b7331db847c605` |
| `card-scripts-4ca96db3.tar.gz` | The card scripts this program uses             | [ProjectIgnis/CardScripts](https://github.com/ProjectIgnis/CardScripts)     | `4ca96db3e1fbbb7e2aca873e1f7c37e4911bb54a` |

`npm run fetch -- --sources` fetches the same from where they come from, and checks each against its hash.

To build the engine from them, put `ygopro-core` into `ocgcore-wasm` as its `cpp/ygo`, put `lua` into that as its `lua/src`, and run `scripts/build.sh`.
