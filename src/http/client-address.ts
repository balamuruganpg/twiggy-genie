import type { FastifyInstance } from "fastify";

/** Removes ports: "1.2.3.4:5678" gives "1.2.3.4", "[2001:db8::1]:443" gives "2001:db8::1". */
export function withoutPorts(header: string): string {
  return header
    .split(",")
    .map((part) => part.trim().replace(/^\[(.+)\](?::\d+)?$/, "$1").replace(/^([\d.]+):\d+$/, "$1"))
    .join(", ");
}

/**
 * Azure's proxy adds the visitor's port to X-Forwarded-For. The port changes with
 * every connection, so with it each connection would get a rate limit of its own.
 */
export function cleanForwardedFor(app: FastifyInstance): void {
  app.addHook("onRequest", async ({ raw: { headers } }) => {
    const header = headers["x-forwarded-for"];
    if (typeof header === "string") headers["x-forwarded-for"] = withoutPorts(header);
  });
}
