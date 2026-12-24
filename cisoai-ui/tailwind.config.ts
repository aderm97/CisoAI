import type { Config } from "tailwindcss";

const config: Config = {
    content: [
        "./pages/**/*.{js,ts,jsx,tsx,mdx}",
        "./components/**/*.{js,ts,jsx,tsx,mdx}",
        "./app/**/*.{js,ts,jsx,tsx,mdx}",
        "./lib/**/*.{js,ts,jsx,tsx,mdx}",
    ],
    darkMode: "class",
    theme: {
        container: {
            center: true,
            padding: "2rem",
            screens: {
                "2xl": "1400px",
            },
        },
        extend: {
            colors: {
                background: "hsl(var(--background))",
                foreground: "hsl(var(--foreground))",
                primary: {
                    DEFAULT: "hsl(var(--primary))",
                    foreground: "hsl(var(--primary-foreground))",
                },
                card: {
                    surface: "hsl(var(--card-surface))",
                    border: "hsl(var(--card-border))",
                },
                muted: {
                    DEFAULT: "hsl(217 33% 17%)", // Fallback based on card-border or similar
                    foreground: "hsl(215 20.2% 65.1%)",
                },
                siren: "#ef4444", // Red-500
                neon: "#10b981", // Emerald-500
                prism: {
                    border: "rgba(165, 180, 252, 0.2)",
                    bg: "rgba(165, 180, 252, 0.05)"
                },
                popover: {
                    DEFAULT: "hsl(var(--popover))",
                    foreground: "hsl(var(--popover-foreground))",
                },
                secondary: {
                    DEFAULT: "hsl(var(--secondary))",
                    foreground: "hsl(var(--secondary-foreground))",
                },
                destructive: {
                    DEFAULT: "hsl(var(--destructive))",
                    foreground: "hsl(var(--destructive-foreground))",
                },
                border: "hsl(var(--border))",
                input: "hsl(var(--input))",
                ring: "hsl(var(--ring))",
            },
            borderRadius: {
                lg: "var(--radius)",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
            fontFamily: {
                sans: ["var(--font-sora)", "ui-sans-serif", "system-ui"],
                mono: ["var(--font-jetbrains-mono)", "ui-monospace", "SFMono-Regular"],
            },
        },
    },
    plugins: [],
};
export default config;
