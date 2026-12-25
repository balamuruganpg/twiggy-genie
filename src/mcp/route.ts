import {
  createMcpHandler,
  isLegacyRequest,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { bearerToken, requireUser } from "../auth/authenticate.js";
import type { Context } from "../domain/context.js";
import { createMcpServer } from "./server.js";
import { tools } from "./tools.js";

/** The SDK works with web-standard requests, so convert Fastify's. */
function toWebRequest(request: FastifyRequest): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined && name !== "content-length") headers.set(name, String(value));
  }
  // The SDK refuses clients that do not list both, although we only ever send JSON.
  headers.set("accept", "application/json, text/event-stream");
  const body = request.method === "POST" ? JSON.stringify(request.body) : undefined;
  return new Request("http://twiggy.internal/mcp", { method: request.method, headers, body });
}

export function mcpRoutes(app: FastifyInstance, ctx: Context): void {
  const serverFor = (userId: string) =>
    createMcpServer(ctx, userId, (problem) => app.log.error({ route: "/mcp", problem }));

  // Clients on the 2026 protocol.
  const modern = createMcpHandler(({ authInfo }) => serverFor(authInfo!.clientId), {
    legacy: "reject",
    responseMode: "json",
    onerror: (error) => app.log.warn({ route: "/mcp", problem: error.message }),
  });
  app.addHook("preClose", () => modern.close());

  /** Clients on the 2025 protocol, which most use today. */
  async function serveLegacy(userId: string, request: Request, parsedBody: unknown) {
    const server = serverFor(userId);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(request, { parsedBody });
    } finally {
      await server.close();
    }
  }

  // For the setup card on the website. The list itself is no secret; using it needs a token.
  app.get("/api/mcp/tools", async () => ({
    tools: tools.map(({ name, description }) => ({ name, description })),
  }));

  app.all("/mcp", async (request, reply) => {
    // Bearer only, never the cookie: another website must not act as the user.
    reply.header("www-authenticate", "Bearer");
    const token = bearerToken(request);
    const userId = await requireUser(ctx.db, token);
    reply.removeHeader("www-authenticate");

    const webRequest = toWebRequest(request);
    if (!(await isLegacyRequest(webRequest, request.body))) {
      const authInfo = { token: token!, clientId: userId, scopes: [] };
      return reply.send(await modern.fetch(webRequest, { authInfo, parsedBody: request.body }));
    }
    if (request.method !== "POST") {
      // Stateless: there is no session to stream from or to delete.
      return reply
        .code(405)
        .header("allow", "POST")
        .send({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
    }
    return reply.send(await serveLegacy(userId, webRequest, request.body));
  });
}
