// Turns the lines of the chat into what the page draws: the tool calls of one turn together,
// and cards for the dishes those calls really found. Nothing here is made up.
import type { Dish, Item, Menu, Search } from "./api.js";
import { money } from "./rupees.js";
import type { Row } from "./useGenie.js";

export type ToolItem = Extract<Item, { type: "tool" }>;
export type ToolRow = Row & { item: ToolItem };
/** What a card shows. */
export interface FoundDish extends Dish {
  restaurant: Pick<Menu, "id" | "name" | "city" | "is_open">;
  eta_is_approximate: boolean;
}
export type Block =
  | { type: "item"; key: string; row: Row }
  | { type: "steps"; key: string; rows: ToolRow[]; isFolded: boolean }
  | { type: "dishes"; key: string; dishes: FoundDish[]; still: boolean };

const MAX_CARDS = 8;
const MAX_STEPS = 3; // a reply with more shows them as one line
const CHANGES = new Set(["add_to_cart", "place_order", "cancel_order", "remember_limits"]); // the other tools only look

function menusIn({ ok, name, result }: ToolItem): Menu[] {
  if (!ok) return [];
  if (name === "search_restaurants") return (result as Search).restaurants;
  return name === "get_menu" ? [result as Menu] : [];
}

/** The dishes of one restaurant, each with what its card needs to know about the restaurant. */
export const dishesOf = ({ dishes, id, name, city, is_open, eta_is_approximate }: Menu): FoundDish[] =>
  dishes.map((dish) => ({ ...dish, restaurant: { id, name, city, is_open }, eta_is_approximate }));

/** The best dish of each restaurant first, then the second best, so the first cards differ. */
function inTurn(menus: Menu[]): FoundDish[] {
  const all = menus.map(dishesOf);
  const longest = Math.max(0, ...all.map((dishes) => dishes.length));
  return Array.from({ length: longest }, (_, i) => i).flatMap((i) => all.flatMap((dishes) => (dishes[i]?.can_add ? [dishes[i]] : [])));
}

const withoutSize = (name: string) => name.replace(/ \([^)]*\)/g, "");

/**
 * The found dishes that Genie's words name together with their restaurant, in the order it
 * names them. If several sizes fit, the one whose price it says is meant.
 */
function namedIn(said: string, dishes: FoundDish[]): FoundDish[] {
  const named = new Map<string, { dish: FoundDish; at: number; exact: boolean }>();
  for (const dish of dishes) {
    const at = said.indexOf(withoutSize(dish.name));
    if (at === -1 || !said.includes(dish.restaurant.name)) continue;
    const kind = `${dish.restaurant.id} ${withoutSize(dish.name)}`;
    const exact = said.includes(money(dish.price));
    const other = named.get(kind);
    if (!other || (exact && !other.exact)) named.set(kind, { dish, at, exact });
  }
  return [...named.values()].sort((a, b) => a.at - b.at).map(({ dish }) => dish);
}

/** What Genie put on the thali comes first, then what it named, then the rest of its last search. */
export function foundDishes(tools: ToolItem[], said = ""): FoundDish[] {
  const added = new Set(
    tools.filter((t) => t.ok && t.name === "add_to_cart").map((t) => t.input as { dish_id: string; quantity?: number })
      .filter((input) => input.quantity !== 0).map((input) => input.dish_id),
  );
  const searches = tools.map((tool) => inTurn(menusIn(tool)));
  const picked = searches.flat().filter((dish) => added.has(dish.id));
  const latest = searches.findLast((dishes) => dishes.length > 0) ?? [];
  const unique = new Map<string, FoundDish>();
  for (const dish of [...picked, ...namedIn(said, searches.flat()), ...latest]) if (!unique.has(dish.id)) unique.set(dish.id, dish);
  return [...unique.values()].slice(0, MAX_CARDS);
}

/** Steps that read the same share a line. A change joins only the step just before it, so the order stays true. */
export function groupSteps(rows: ToolRow[]): ToolRow[][] {
  const groups: ToolRow[][] = [];
  for (const row of rows) {
    const { name, label, ok } = row.item;
    const group = (CHANGES.has(name) ? groups.slice(-1) : groups)
      .find(([first]) => first!.item.name === name && first!.item.label === label && first!.item.ok === ok);
    if (group) group.push(row);
    else groups.push([row]);
  }
  return groups;
}

/** The one line for many steps. It never says "checked" when something was changed. */
export function sumUp(rows: ToolRow[]): string {
  const failed = rows.filter(({ item }) => !item.ok).length;
  const what = rows.some(({ item }) => CHANGES.has(item.name)) ? `Took ${rows.length} steps` : `Checked ${rows.length} things`;
  return failed > 0 ? `${what}, ${failed} did not work` : what;
}

/** A saved chat does not say where a reply began: at a message, or at a button on one of these cards. */
export const startsTurn = (item: Item, before: Item | undefined) =>
  item.type === "user" || (before !== undefined && ["preview", "approval", "order", "cancel"].includes(before.type));

const isTool = (row: Row | undefined): row is ToolRow => row?.item.type === "tool";

/** `running`: Genie is still busy with the last turn, so it may search again. */
export function toBlocks(rows: Row[], running: boolean): Block[] {
  const blocks: Block[] = [];
  for (let from = 0; from < rows.length; ) {
    const end = rows.findIndex((row, i) => i > from && row.turn !== rows[from]!.turn);
    const turn = rows.slice(from, end === -1 ? undefined : end);
    from += turn.length;
    const tools = turn.filter(isTool);
    const isFolded = tools.length > MAX_STEPS; // then all steps of the reply stand where the first one was
    const isOpen = running && from === rows.length && ["user", "tool", "assistant"].includes(turn.at(-1)!.item.type);
    const said = turn.map(({ item }) => (item.type === "assistant" ? item.text : "")).join("\n");
    const dishes = isOpen ? [] : foundDishes(tools.map((row) => row.item), said);
    const lastSearch = tools.findLast((row) => inTurn(menusIn(row.item)).length > 0);
    // The cards come after what Genie said about them, and before the next step.
    const after = turn.indexOf(lastSearch!);
    let waiting = false;
    turn.forEach((row, i) => {
      if (isTool(row)) {
        const last = blocks.at(-1);
        if (isFolded) {
          if (row === tools[0]) blocks.push({ type: "steps", key: `s${row.key}`, rows: tools, isFolded });
        } else if (last?.type === "steps" && isTool(turn[i - 1])) last.rows.push(row);
        else blocks.push({ type: "steps", key: `s${row.key}`, rows: [row], isFolded });
      } else blocks.push({ type: "item", key: `i${row.key}`, row });
      if (row === lastSearch) waiting = true;
      const next = turn[i + 1];
      const goesOn = isTool(row) ? isTool(next) || next?.item.type === "assistant" : false;
      if (!waiting || goesOn || dishes.length === 0 || i < after) return;
      blocks.push({ type: "dishes", key: `d${lastSearch!.key}`, dishes, still: turn.every((r) => r.still) });
      waiting = false;
    });
  }
  return blocks;
}
