// Measures how long each request took on the server, and how much of that was waiting
// for the database. What a person waits beyond the server's time is their connection.
import { AsyncLocalStorage, AsyncResource } from "node:async_hooks";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";

interface Wait { running: number; since: number; ms: number }
interface Timing {
  connect: Wait; // waiting for a free connection, or for a new one to open
  database: Wait; // that, plus the queries themselves
  queries: number;
}

const none = (): Wait => ({ running: 0, since: 0, ms: 0 });
const current = new AsyncLocalStorage<Timing>();
const timings = new WeakMap<FastifyRequest, Timing>();

/** Two waits at the same moment count once, so the sum never exceeds the real time. */
function start(...waits: Wait[]): () => void {
  for (const wait of waits) if (wait.running++ === 0) wait.since = performance.now();
  return () => {
    for (const wait of waits) if (--wait.running === 0) wait.ms += performance.now() - wait.since;
  };
}

type Callback = (...results: unknown[]) => void;
/** Calls `run` and `done` when it finished, whether it answers a callback or a promise. */
function until(done: () => void, args: unknown[], run: (args: unknown[]) => unknown): unknown {
  const last = args.at(-1);
  if (typeof last === "function") {
    // Bound, because the pool may call it while it serves another request.
    const answer = AsyncResource.bind(last as Callback);
    return run([...args.slice(0, -1), (...results: unknown[]) => (done(), answer(...results))]);
  }
  const result = run(args) as Promise<unknown>;
  result.then(done, done);
  return result;
}

class TimedClient extends pg.Client {
  override query(...args: unknown[]): never {
    const timing = current.getStore();
    const run = (list: unknown[]) => (super.query as (...list: unknown[]) => unknown)(...list);
    if (!timing) return run(args) as never;
    timing.queries++;
    return until(start(timing.database), args, run) as never;
  }
}

/** A normal pool that also notes its waiting times for the request that is running. */
export class TimedPool extends pg.Pool {
  constructor(options: pg.PoolConfig) {
    super({ ...options, Client: TimedClient } as pg.PoolConfig);
  }
  override connect(...args: unknown[]): never {
    const timing = current.getStore();
    const run = (list: unknown[]) => (super.connect as (...list: unknown[]) => unknown)(...list);
    if (!timing) return run(args) as never;
    return until(start(timing.connect, timing.database), args, run) as never;
  }
}

const rounded = (ms: number) => Math.round(ms * 10) / 10;

export function timeRequests(app: FastifyInstance): void {
  // After the body was read, so everything the route does belongs to this request.
  app.addHook("preValidation", (request, _reply, next) => {
    const timing = { connect: none(), database: none(), queries: 0 };
    timings.set(request, timing);
    current.run(timing, next);
  });
  // The browser shows this under Network, Timing. Not for logins: how long a password check
  // takes is nobody else's business.
  app.addHook("onSend", async (request, reply) => {
    const timing = timings.get(request);
    if (!timing || request.url.startsWith("/api/auth/")) return;
    const { database, connect } = timing;
    reply.header(
      "server-timing",
      `total;dur=${rounded(reply.elapsedTime)}, db;dur=${rounded(database.ms)}, connect;dur=${rounded(connect.ms)}`,
    );
  });
  app.addHook("onResponse", async (request, reply) => {
    const timing = timings.get(request);
    if (!timing || timing.queries === 0) return; // pages and pictures do not need the database
    request.log.info({
      timing: request.routeOptions.url,
      method: request.method,
      status: reply.statusCode,
      server_ms: rounded(reply.elapsedTime),
      db_ms: rounded(timing.database.ms),
      db_connect_ms: rounded(timing.connect.ms),
      db_queries: timing.queries,
    });
  });
}
