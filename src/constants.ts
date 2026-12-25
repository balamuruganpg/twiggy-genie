export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

// Public on purpose: this shared login is on the welcome page and in the README.
export const DEMO_EMAIL = "demo@twiggy.example";
export const DEMO_PASSWORD = "twiggy-demo-2026";
