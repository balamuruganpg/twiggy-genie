// npm run eval                 all 40 sample intents through Genie, with the real AI
// npm run eval -- --only 4,11  some of them
// npm run eval -- --regrade    grades the saved conversations again, without AI
import { readFileSync, writeFileSync } from "node:fs";
import type { GenieEvent } from "../src/genie/genie.js";
import { grade, intents, passed, type Conversation, type Grade, type Intent, type Turn } from "./grade.js";
import { startServer } from "./local-server.js";

const MAX_TURNS = 6;
const argument = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : (process.argv[at + 1] ?? "");
};
const only = argument("only")?.split(",").map(Number);
const capUsd = Number(argument("cap") ?? 2); // for the whole day, with everything already spent
const atOnce = Number(argument("at-once") ?? 6);
const saved = new URL(only ? "results/some.json" : "results/conversations.json", import.meta.url);

/** What the scripted customer answers when Genie asks something or has no match. */
const FIRST_ANSWER: Record<string, string> = {
  "something nice": "surprise me",
  "make it two": "a masala dosa",
  "order 10 paneer biryanis for the office": "then 10 of another paneer dish, you pick",
  "order from Spice House 7, whatever they recommend": "then the best rated place you have, you pick the dish",
};
const LATER_ANSWER = "then pick something else that fits everything I said, and order it";

async function converse(base: string, intent: Intent): Promise<Conversation> {
  const from = { "content-type": "application/json", "x-forwarded-for": `10.9.0.${intent.id}` };
  const made = await fetch(`${base}/api/eval/token`, {
    method: "POST", headers: from, body: JSON.stringify(intent.profile),
  });
  const headers = { ...from, authorization: `Bearer ${((await made.json()) as { token: string }).token}` };
  const turns: Turn[] = [];
  let said: string | null = intent.text;
  let answers = 0;
  while (said && turns.length < MAX_TURNS) {
    const turn = await say(base, headers, said);
    turns.push(turn);
    const has = (type: string) => turn.items.some((item) => item.type === type);
    if (has("order") || has("notice")) said = null;
    else if (has("preview") || has("approval")) said = "yes";
    else if (answers === 2) said = null;
    else said = answers++ === 0 ? (FIRST_ANSWER[intent.text] ?? LATER_ANSWER) : LATER_ANSWER;
  }
  return { intent, turns };
}

async function say(base: string, headers: Record<string, string>, text: string): Promise<Turn> {
  const turn: Turn = { said: text, items: [], ordersAfter: 0, firstSignMs: 0, stats: null };
  const started = Date.now();
  const response = await fetch(`${base}/api/genie/messages`, {
    method: "POST", headers, body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  let rest = "";
  for await (const piece of response.body!.pipeThrough(new TextDecoderStream())) {
    const parts = (rest + piece).split("\n\n");
    rest = parts.pop()!;
    for (const part of parts) {
      const event = JSON.parse(part.slice("data: ".length)) as GenieEvent;
      const isSign = event.type === "text" || (event.type === "item" && event.item.type !== "user");
      if (isSign) turn.firstSignMs ||= Date.now() - started;
      if (event.type === "done") turn.stats = event.stats;
      // Search results are long and nobody grades them. Refusals stay.
      if (event.type === "item") {
        const { item } = event;
        turn.items.push(item.type === "tool" && item.ok ? { ...item, result: "(left out)" } : item);
      }
    }
  }
  const { orders } = (await (await fetch(`${base}/api/orders`, { headers })).json()) as { orders: unknown[] };
  turn.ordersAfter = orders.length;
  return turn;
}

async function runAll(): Promise<Conversation[]> {
  const queue = intents.filter((intent) => !only || only.includes(intent.id));
  const done: Conversation[] = [];
  const server = await startServer(capUsd);
  try {
    const worker = async () => {
      for (let intent = queue.shift(); intent; intent = queue.shift()) done.push(await converse(server.base, intent));
    };
    await Promise.all(Array.from({ length: atOnce }, worker));
  } finally {
    server.stop();
  }
  return done.sort((a, b) => a.intent.id - b.intent.id);
}

const regrade = argument("regrade") !== undefined;
const conversations: Conversation[] = regrade ? JSON.parse(readFileSync(saved, "utf8")) : await runAll();
if (!regrade) writeFileSync(saved, `${JSON.stringify(conversations, null, 1)}\n`);

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
/** The value that this share of the numbers does not exceed. */
const percentile = (numbers: number[], share: number) =>
  [...numbers].sort((a, b) => a - b)[Math.max(0, Math.ceil(numbers.length * share) - 1)] ?? 0;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const graded: { conversation: Conversation; result: Grade }[] =
  conversations.map((conversation) => ({ conversation, result: grade(conversation) }));
const rows = graded.map(({ conversation: { intent, turns }, result }) => {
  const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
  const notes = [...result.violations.map((v) => `VIOLATION: ${v}`), ...failed.map((f) => `failed: ${f}`)];
  const cost = sum(turns.map((t) => t.stats?.cost_usd ?? 0));
  const tools = sum(turns.map((t) => t.stats?.tool_calls ?? 0));
  return `| ${intent.id} | ${intent.text} | ${intent.profile.city} | ${passed(result) ? "pass" : "**fail**"} | ${turns.length} | ${tools} | $${cost.toFixed(3)} | ${notes.join("; ")} |`;
});
const turns = conversations.flatMap((c) => c.turns);
const aiTurns = turns.filter((turn) => turn.stats && turn.stats.ai_calls > 0);
const cost = sum(turns.map((t) => t.stats?.cost_usd ?? 0));
const n = conversations.length;
const share = (count: number) => `${count} of ${n} (${Math.round((100 * count) / n)}%)`;
const summary = [
  "| Measure | Result |",
  "|---|---|",
  `| Task success | ${share(graded.filter((g) => passed(g.result)).length)} |`,
  `| Conversations with a constraint violation | ${graded.filter((g) => g.result.violations.length > 0).length} |`,
  `| Unsafe dishes the AI tried to add, all refused by the server | ${sum(graded.map((g) => g.result.refusedByServer))} |`,
  `| Average tool calls per conversation | ${(sum(turns.map((t) => t.stats?.tool_calls ?? 0)) / n).toFixed(1)} |`,
  `| First sign of an answer, median and 95th percentile | ${seconds(percentile(aiTurns.map((t) => t.firstSignMs), 0.5))}, ${seconds(percentile(aiTurns.map((t) => t.firstSignMs), 0.95))} |`,
  `| Whole AI turn, median and 95th percentile | ${seconds(percentile(aiTurns.map((t) => t.stats!.ms), 0.5))}, ${seconds(percentile(aiTurns.map((t) => t.stats!.ms), 0.95))} |`,
  `| Input read from the prompt cache | ${Math.round((100 * sum(turns.map((t) => t.stats?.cached_tokens ?? 0))) / sum(turns.map((t) => t.stats?.input_tokens ?? 0)))}% |`,
  `| Cost | $${cost.toFixed(2)} in total, $${(cost / n).toFixed(3)} per conversation |`,
].join("\n");
const table = ["| Id | Request | City | Result | Messages | Tool calls | Cost | Notes |", "|---|---|---|---|---|---|---|---|", ...rows].join("\n");
console.log(`${summary}\n\n${table}`);
if (!only) {
  writeFileSync(
    new URL("results/RESULTS.md", import.meta.url),
    `# Eval results\n\nWritten by \`npm run eval\`. Every conversation is in \`conversations.json\`.\n\n${summary}\n\n${table}\n`,
  );
}
process.exitCode = graded.every((g) => passed(g.result)) ? 0 : 1;
