// What the AI can do. place_order is missing on purpose: only code calls it, after a yes.
// cancel_order only asks the user; code cancels after a yes.
import { z } from "zod";
import type { Catalog } from "../catalog/load.js";
import { DIETS } from "../constants.js";
import { tools as orderingTools, type Tool, type ToolResult } from "../mcp/tools.js";
import type { ModelTool } from "./model.js";

const byName = new Map(orderingTools.map((tool) => [tool.name, tool]));
export const previewTool = byName.get("preview_order")!;
export const placeTool = byName.get("place_order")!;
export const cancelTool = byName.get("cancel_order")!;

export const askInput = z.strictObject({
  question: z.string().trim().min(1).max(300),
  options: z.array(z.string().trim().min(1).max(60)).max(4).default([]).describe("Short answers to tap"),
});

export const limitsInput = z.strictObject({
  diet: z.enum(DIETS).optional(),
  allergens: z.array(z.string().max(100)).max(20).default([]).describe("Such as ['peanut']"),
}).refine(({ diet, allergens }) => diet || allergens.length > 0, "give a diet or an allergen");

/** The turn ends with the preview, so the AI's reason has to travel with it. */
export const previewForAi = previewTool.input.extend({
  note: z
    .string()
    .max(300)
    .optional()
    .describe("One short sentence to show with the preview: why this dish, or what you assumed"),
});

const schemaOf = (input: z.ZodType) => {
  const { $schema: _, ...schema } = z.toJSONSchema(input, { io: "input" });
  return schema;
};

/** The ordering tools the AI may call by name. */
export const callable = new Map<string, Tool>(
  orderingTools.filter((tool) => tool !== placeTool).map((tool) => [tool.name, tool]),
);

export const modelTools: ModelTool[] = [
  ...[...callable.values()].map((tool) => ({
    name: tool.name,
    description:
      tool === previewTool
        ? "Show the user the cart with total, address and delivery estimate, and ask for their yes. " +
          "This ends your turn. The server places the order after they agree; you cannot."
        : tool === cancelTool
          ? "Ask the user to confirm cancelling an order, when they want that. This ends your turn. " +
            "The server cancels it after their yes. Possible only until cooking starts."
          : tool.description,
    inputSchema: schemaOf(tool === previewTool ? previewForAi : tool.input),
  })),
  {
    name: "ask_user",
    description:
      "Ask the user one short question when you cannot act without the answer. Ends your turn. " +
      "Refused if your last turn was also a question.",
    inputSchema: schemaOf(askInput),
  },
  {
    name: "remember_limits",
    description:
      "Save an allergy or a stricter diet that the user mentions in chat, before you search. The " +
      "server then enforces it for this chat. It cannot loosen the profile.",
    inputSchema: schemaOf(limitsInput),
  },
];

/** One readable line about a tool call, for the person. */
export function describeCall(catalog: Catalog, tool: Tool, rawInput: unknown, result: ToolResult): string {
  const input = (rawInput ?? {}) as Record<string, unknown>;
  const problem = result.ok ? "" : `: ${result.data.error.message}`;
  const data = result.data as Record<string, any>;
  switch (tool.name) {
    case "search_restaurants": {
      const what = [
        input.max_spice !== undefined && "mild",
        input.min_spice !== undefined && "spicy",
        input.veg === true && "veg",
        input.query ?? input.cuisine ?? "dishes",
        input.max_price !== undefined && `under Rs ${input.max_price}`,
        input.max_eta_minutes !== undefined && `within ${input.max_eta_minutes} min`,
      ].filter(Boolean);
      const total = data.total_restaurants;
      const count = result.ok ? `: ${total} ${total === 1 ? "restaurant" : "restaurants"}` : problem;
      return `Searched ${what.join(" ")}${count}`;
    }
    case "get_menu":
      return result.ok ? `Read the menu of ${data.name}` : `Could not read the menu${problem}`;
    case "add_to_cart": {
      const dish = catalog.dishes.get(String(input.dish_id))?.name ?? String(input.dish_id);
      const quantity = input.quantity ?? 1;
      if (!result.ok) return `Could not add ${dish}${problem}`;
      if (input.mode !== "set") return `Added ${quantity} × ${dish}`;
      return quantity === 0 ? `Removed ${dish}` : `Changed ${dish} to ${quantity}`;
    }
    case "view_cart":
      return `Looked at the cart${problem}`;
    case "preview_order":
      return result.ok ? "Checked the cart and the total" : `Could not prepare the order${problem}`;
    case "place_order":
      return result.ok ? "Placed the order after your yes" : `Did not order${problem}`;
    case "track_order":
      return result.ok ? `Checked the order: ${data.status}` : `Could not find the order${problem}`;
    case "cancel_order":
      return result.ok ? "Cancelled the order" : `Could not cancel${problem}`;
    default:
      return tool.title + problem;
  }
}
