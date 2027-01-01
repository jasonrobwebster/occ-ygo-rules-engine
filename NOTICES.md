# Notices

This program as a whole is under the GNU Affero General Public License, version 3 or any later version. Its text is in [LICENSE](LICENSE).

Copyright (C) 2026 the authors of this program.

It is made of the parts below, which other people wrote. `npm run fetch` gets the engine and the scripts as [`pins.json`](pins.json) says, and the build puts them, unchanged, in what is served. In this folder, `release/` has the `.wasm` file and the wrapper within the worker file, and `test/served/` has the shared scripts.

| Part                                       | What it does here                                                                      | Licence           | Version                            | Source                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------- | ---------------------------------- | ------------------------------------------------------------------------------------------- |
| ocgcore-wasm                               | The wrapper: starts the engine in a browser and reads its messages. In the worker file | MIT               | 0.1.7                              | <https://github.com/n1xx1/ocgcore-wasm> at `70003ac4ffc55c32f4061d405a926a693ee2cc6a`       |
| EDOPro's core (ygopro-core)                | The engine. In the `.wasm` file                                                        | AGPL-3.0-or-later | Its commit                         | <https://github.com/edo9300/ygopro-core> at `1e3bcfd95560eea7bddd00ef79a13b247d9a6585`      |
| The older core that EDOPro's was made from | Parts of the engine                                                                    | MIT               | Within EDOPro's core               | <https://github.com/Fluorohydride/ygopro-core>                                              |
| Lua                                        | Runs the card scripts. In the `.wasm` file                                             | MIT               | 5.4.8                              | <https://github.com/lua/lua> at `6e22fedb74cf0c9b6656e9fce8b7331db847c605`                  |
| Emscripten's runtime                       | Joins the `.wasm` file to the browser. In both files                                   | MIT               | 4.0.9, as the wrapper's build says | <https://github.com/emscripten-core/emscripten>                                             |
| Project Ignis's card scripts               | What each card does. In the card files and the shared scripts                          | AGPL-3.0-or-later | Its commit                         | <https://github.com/ProjectIgnis/CardScripts> at `4ca96db3e1fbbb7e2aca873e1f7c37e4911bb54a` |

Of the card scripts, the shared ones and those in `official/` and `pre-release/` are used, and one file of `pre-errata/`: `c88264978.lua`, for Red-Eyes Darkness Metal Dragon. `pins.json` has that file as an entry of its own, at the same commit.

The npm package ocgcore-wasm is labelled MIT, and that is true of the wrapper. The `.wasm` inside it is EDOPro's core, so that file is under the AGPL.

## The engine's source

- The npm record of ocgcore-wasm 0.1.7 names the commit of its repository given above. That repository has EDOPro's core at the commit above as its `cpp/ygo`, which has Lua at the commit above as its `lua/src`. The build script is `scripts/build.sh`. We haven't built the engine again ourselves to compare.
- `npm run fetch -- --sources` fetches all three at those commits, checked against their hashes, into `dist/fetched/sources/`.
- In an archive of this folder that came with a page, `SOURCES.txt` says where copies of them are.
- **When this program is published or served, copies of these three sources and of the card scripts should go beside it.** They are in other people's repositories, and a link is of no use if one of those goes away.

## Copyright and permission notices

### ocgcore-wasm

Copyright (c) 2025 Simone Miraglia. Under the MIT licence below.

### EDOPro's core

Copyright (C) 2019-2026 Edoardo Lolletti (edo9300). See its version history for a full list of authors. Its random numbers are also Copyright (c) 2020 Dylam De La Torre (DyXel). Under the AGPL, version 3 or any later version.

### The older core

Copyright (c) 2010-2015 Argon Sun (Fluorohydride). Lead maintainers DailyShana and mercury233. Under the MIT licence below.

### Lua

Copyright (C) 1994-2025 Lua.org, PUC-Rio. Under the MIT licence below.

### Emscripten

Copyright (c) 2010-2014 Emscripten authors, see its AUTHORS file. Under the MIT licence below, which is one of the two it offers.

### The card scripts

Copyright (C) 2020 Project Ignis contributors. See their version history, and the author line in each file. Under the AGPL, version 3 or any later version.

### The MIT licence

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Tools, which aren't shipped

esbuild (MIT) makes the worker file, and playwright-core (Apache-2.0) runs the browser tests. `package-lock.json` has their exact versions.

## Names

Yu-Gi-Oh! belongs to Konami and its licensors. This program isn't theirs, and they haven't approved it. It has no card texts and no card pictures.
