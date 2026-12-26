# Hamster vs. Croissant: The Wordless Rescue

![Node](https://img.shields.io/badge/node-22-green)
![License](https://img.shields.io/badge/license-MIT-blue)
![make.fun](https://img.shields.io/badge/make.fun-bounty-orange)

A wordless comedy picture for the make.fun bounty
[u-luna-dev-hamster-vs-croissant-the-wordless-rescue-38275c2f](https://make.fun/bounty/u-luna-dev-hamster-vs-croissant-the-wordless-rescue-38275c2f):
a tiny, determined hamster — cheek pouches stuffed, eyes squeezed shut,
feet braced, sweat flying — hauling an enormous golden croissant across a
cozy kitchen counter by a rope, leaving a crumb trail on the gingham cloth.
No text anywhere; the strain and the scale carry the joke.

## How it works

`main.ts` is a fully procedural, deterministic renderer using only the Node
standard library: signed-distance shapes with anti-aliasing (ellipses,
capsules, arcs, polygons) painted in layers — kitchen wall, arched window,
shelf of jars, wooden counter, the nine-lobed baked croissant with flaky
highlights and toasted speckle, then the hamster — and its own PNG encoder
(CRC32 + `node:zlib`). No network, no dependencies, byte-identical output
on every run.

## Run

```sh
node main.ts   # writes entry.png (1024x1024) and /output/entry.png
```

![entry](entry.png)
