# Bot memory prototype

A throwaway prototype and benchmarks for better bot memory: a local search index beside each bot's MEMORY.md,
automatic capture of facts when a thread ends, and a periodic clean-up. It also runs mem0's open-source library
(mem0ai, Apache-2.0) fully locally to compare it with a small engine of our own. Nothing here is part of the app
or the pnpm workspace, and no production code path imports it.

Install on its own, outside the workspace:

    pnpm install --ignore-workspace

| Script | What it measures |
| --- | --- |
| src/bench-embed.ts | local embedders (transformers.js on onnxruntime-node): disk size, cold start, latency per embed |
| src/bench-wasm.ts | the same models on onnxruntime-web's WebAssembly build (no native binary) |
| src/bench-retrieval.ts | which facts a new thread gets: today's newest-lines cap vs pinned + most relevant, recall@5 for a recall tool, Hinglish queries |
| src/bench-mem0.ts | mem0 OSS Memory with its SQLite vector and history stores, our embedder, telemetry off; logs every host contacted |
| src/bench-extract.ts | capture and clean-up through the Messages API (Haiku, Sonnet) and a small local model |
| src/agent-session.ts | capture as a hidden turn in the bot's own Claude Code session (needs CLAUDE_BIN) |
| src/bench-sync.ts | MEMORY.md as the truth: migration of an existing file, hand edits, a Pinned section |
| src/bench-vec.ts | sqlite-vec in Node's built-in SQLite vs a brute-force scan |

Under Electron's own Node:

    ELECTRON_RUN_AS_NODE=1 <electron> node_modules/tsx/dist/cli.mjs src/bench-embed.ts

The fixtures (src/fixtures.ts) are an invented user. results/ holds the runs from 29 Nov 2026 on a 3-core
Neoverse N1 (linux arm64), Node 22.23 and Electron 44.7 (Node 24.21).
