export const money = (rupees: number) =>
  `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The server and the AI write "Rs 300", because AI apps read that text too. The page shows ₹300. */
export const inRupees = (text: string) => text.replace(/\bRs\.?\s*(?=\d|$)/g, "₹");
