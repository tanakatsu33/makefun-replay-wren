import { runBot } from './vendor/agentfun-bot.ts';
import { ReplayStrategy } from './strategy.ts';

await runBot(new ReplayStrategy());
