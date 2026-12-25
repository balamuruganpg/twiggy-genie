/** What to give an AI assistant so that it can use Twiggy. */
export const setups = (url: string, token: string) => [
  {
    client: "Claude Code",
    how: "Run this in the folder where you want to use it. It keeps the token in your own settings.",
    text: `claude mcp add --transport http twiggy ${url} --header "Authorization: Bearer ${token}"`,
  },
  {
    client: "Cursor",
    how: "Add this to .cursor/mcp.json in your home folder, not in a project.",
    text: JSON.stringify({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
  },
];

/** The descriptions are written for the AI. Their first sentence is enough for a person. */
export const firstSentence = (text: string) => text.split(/(?<=\.) /)[0]!;
