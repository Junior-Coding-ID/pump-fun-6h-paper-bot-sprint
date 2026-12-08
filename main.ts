// Whale entry point. The grader runs `node /bot/main.ts` (Node 22, type-stripping).

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
