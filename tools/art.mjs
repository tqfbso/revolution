// `npm run art`: rebuild every model from its script, in one command.
//   1. the block's structure as JSON (tools/blockjson.ts)
//   2. headless Blender builds the models into art/out/ (art/build.py; set BLENDER_PYTHON
//      to a Python that has the `bpy` package, default python3)
//   3. compression into public/models/ (tools/compress.mjs)
/* global process */
import { execFileSync } from 'node:child_process';

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
run('npx', ['vite-node', 'tools/blockjson.ts']);
run(process.env.BLENDER_PYTHON ?? 'python3', ['art/build.py']);
run('node', ['tools/compress.mjs']);
