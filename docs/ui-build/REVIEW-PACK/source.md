# UI source for the designer

Copied from the application at Phase 0. These are the current tokens, shared controls and status maps. Mockup HTML in `docs/ui-design/` is reference only and is not copied here.

## tailwind.config.ts

```
import type { Config } from "tailwindcss";
import { dsTailwindTheme } from "./lib/design-tokens.ts";

const dsSans = ["var(--ds-font-sans)", "Segoe UI", "system-ui", "-apple-system", "Helvetica Neue", "Arial", "sans-serif"];

const config: Config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: dsSans,
        display: dsSans,
        body: dsSans,
        segoe: ["Segoe UI", "Segoe UI Web (West European)", "system-ui", "sans-serif"],
      },
      fontSize: { ...dsTailwindTheme.fontSize },
      colors: {
        ...dsTailwindTheme.colors,
        // Legacy tokens below are still read by feature screens; they alias the approved palette.
        // New work should use the `ds` namespace.
        navy: {
          DEFAULT: "#0d0e10",
          mid: "#2b2d31",
          light: "#3a3d42",
        },
        accent: {
          DEFAULT: "#0d0e10",
          bright: "#646f79",
        },
        gold: {
          DEFAULT: "#8a5a00",
          light: "#fbe3a1",
        },
        teal: {
          DEFAULT: "#2e7d4f",
        },
        rose: {
          DEFAULT: "#b42318",
        },
        violet: {
          DEFAULT: "#3d5a78",
        },
        surface: {
          DEFAULT: "#f3f3f3",
          2: "#ebebeb",
        },
        "design-border": "#e7e7e7",
        "text-primary": "#0d0d0d",
        "text-secondary": "#646f79",
        "text-muted": "#646f79",
        // Legacy MS colors (keep for backwards compatibility)
        "ms-purple": "#742774",
        "ms-bg": "#f3f2f1",
        "ms-border": "#edebe9",
        "ms-text": "#323130",
        "ms-muted": "#605e5c",
        "ms-link": "#0078d4",
        "ms-green": "#107c10",
        "ms-avatar-blue": "#0078d4",
        "ms-avatar-green": "#107c10",
        "ms-avatar-red": "#a80000",
        "ms-avatar-purple": "#8764b8",
        "ms-avatar-orange": "#ca5010",
        "ms-avatar-teal": "#038387",
        "ms-avatar-gray": "#5a5a5a",
        "ms-hover": "#edebe9",
        // Shadcn compatible colors
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        ...dsTailwindTheme.borderRadius,
        card: "8px",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "4px",
      },
      boxShadow: {
        ...dsTailwindTheme.boxShadow,
        card: "none",
        "card-hover": "0 0 0 1px #d0d4d8",
      },
      animation: {
        "fade-up": "fadeUp 0.4s ease both",
        "pulse-slow": "pulse-opacity-slow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
      keyframes: {
        fadeUp: {
          from: { opacity: "0", transform: "translateY(14px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-opacity-slow": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
```

## app/globals.css

```
@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  /*
   * Design system (Asana-inspired enterprise direction). Single source of token values; lib/design-tokens.ts
   * maps these into Tailwind (`ds-*` colours, `rounded-ds-*`, `shadow-ds-*`, `text-ds-*`) and inline styles.
   */
  :root {
    --ds-background: #ffffff;
    --ds-surface: #f3f3f3;
    --ds-surface-elevated: #ffffff;
    --ds-surface-hover: #ebebeb;
    --ds-text-primary: #0d0d0d;
    --ds-text-secondary: #646f79;
    /* 3.1:1 on white: placeholders, disabled text and non-essential metadata only. */
    --ds-text-muted: #8b949e;
    --ds-primary: #646f79;
    --ds-primary-hover: #545e67;
    --ds-on-primary: #ffffff;
    --ds-accent: #0d0e10;
    --ds-accent-hover: #2b2d31;
    --ds-border: #e7e7e7;
    --ds-border-subtle: #f3f3f3;
    --ds-border-strong: #d0d4d8;
    /* Form control outlines need 3:1 against the canvas (WCAG 1.4.11); hairline --ds-border is too faint. */
    --ds-border-control: #8b949e;
    --ds-focus: #0d0e10;
    /* Height of the sticky app top bar (components/layout/top-nav.tsx `h-14`); overlays offset below it. */
    --ds-app-header-height: 3.5rem;

    /*
     * Accent families. The base accent values are for icons, dots and thin markers only: they are below 4.5:1 on white,
     * so text in an accent family uses the darker semantic text colour (success / warning / error / lavender-text).
     * coral = attention, mint = success/completion, lavender = people/collaboration/delegation/360, amber = pending.
     */
    --ds-coral: #f87171;
    --ds-coral-subtle: #fef2f2;
    --ds-coral-border: #fbd5d5;
    --ds-mint: #34d399;
    --ds-mint-subtle: #ecfdf5;
    --ds-mint-border: #bbf0d9;
    --ds-lavender: #a78bfa;
    --ds-lavender-subtle: #f5f3ff;
    --ds-lavender-border: #e2d9fd;
    --ds-lavender-text: #6d28d9;
    --ds-amber: #fbbf24;
    --ds-amber-subtle: #fffbeb;
    --ds-amber-border: #fbe3a1;

    --ds-success: #2e7d4f;
    --ds-success-subtle: var(--ds-mint-subtle);
    --ds-success-border: var(--ds-mint-border);
    --ds-warning: #8a5a00;
    --ds-warning-subtle: var(--ds-amber-subtle);
    --ds-warning-border: var(--ds-amber-border);
    --ds-error: #b42318;
    --ds-error-subtle: var(--ds-coral-subtle);
    --ds-error-border: var(--ds-coral-border);
    --ds-info: #3d5a78;
    --ds-info-subtle: #f1f4f7;
    --ds-info-border: #d9e1e9;

    --ds-overlay: rgba(13, 13, 13, 0.4);

    --ds-radius-control: 6px;
    --ds-radius-button: 6px;
    --ds-radius-panel: 8px;
    --ds-radius-popover: 10px;
    --ds-radius-modal: 12px;
    --ds-radius-badge: 4px;

    --ds-space-1: 4px;
    --ds-space-2: 8px;
    --ds-space-3: 12px;
    --ds-space-4: 16px;
    --ds-space-6: 24px;
    --ds-space-8: 32px;

    --ds-shadow-popover: 0 4px 12px rgba(13, 13, 13, 0.08), 0 0 0 1px rgba(13, 13, 13, 0.04);
    --ds-shadow-dialog: 0 16px 40px rgba(13, 13, 13, 0.16), 0 0 0 1px rgba(13, 13, 13, 0.04);

    --ds-duration-fast: 100ms;
    --ds-duration-base: 150ms;
    --ds-duration-slow: 200ms;
    --ds-ease: cubic-bezier(0.2, 0, 0, 1);

    /* --font-inter is set on <html> by next/font in app/layout.tsx. */
    --ds-font-sans: var(--font-inter, "Segoe UI"), "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;
  }

  /*
   * Legacy tokens below are read directly (var(--surface), var(--accent), hsl(var(--primary)), ...) by the app shell
   * and feature screens. They alias the approved --ds-* palette so unmigrated screens render in the same system.
   * --text-muted maps to the secondary gray because legacy screens use it for readable body/meta text.
   */
  :root {
    /* Design System Colors */
    --navy: var(--ds-accent);
    --navy-mid: var(--ds-accent-hover);
    --navy-light: #3a3d42;
    --accent: var(--ds-accent);
    --accent-bright: var(--ds-text-secondary);
    --gold: var(--ds-warning);
    --gold-light: var(--ds-warning-border);
    --teal: var(--ds-success);
    --rose: var(--ds-error);
    --violet: var(--ds-info);
    --surface: var(--ds-surface);
    --surface-2: var(--ds-surface-hover);
    --border-color: var(--ds-border);
    --text-primary: var(--ds-text-primary);
    --text-secondary: var(--ds-text-secondary);
    --text-muted: var(--ds-text-secondary);
    
    /* Design System Radii */
    --radius: 8px;
    --radius-sm: 6px;
    
    /* Design System Shadows */
    --shadow-card: none;
    --shadow-hover: 0 0 0 1px var(--ds-border-strong);

    /* Shadcn compatible tokens (HSL equivalents of the --ds-* palette) */
    --background: 0 0% 100%;
    --foreground: 0 0% 5%;
    --card: 0 0% 100%;
    --card-foreground: 0 0% 5%;
    --popover: 0 0% 100%;
    --popover-foreground: 0 0% 5%;
    --primary: 225 11% 6%;
    --primary-foreground: 0 0% 100%;
    --secondary: 0 0% 95%;
    --secondary-foreground: 0 0% 5%;
    --muted: 0 0% 95%;
    --muted-foreground: 209 10% 43%;
    --accent-hsl: 0 0% 95%;
    --accent-foreground: 0 0% 5%;
    --destructive: 4 77% 40%;
    --destructive-foreground: 0 0% 100%;
    --border: 0 0% 91%;
    --input: 210 8% 83%;
    --ring: 225 11% 6%;
  }

  .dark {
    --background: 222 47% 11%;
    --foreground: 210 40% 98%;
    --card: 222 47% 11%;
    --card-foreground: 210 40% 98%;
    --popover: 222 47% 11%;
    --popover-foreground: 210 40% 98%;
    --primary: 217 91% 60%;
    --primary-foreground: 222 47% 11%;
    --secondary: 217 33% 17%;
    --secondary-foreground: 210 40% 98%;
    --muted: 217 33% 17%;
    --muted-foreground: 215 20% 65%;
    --accent-hsl: 217 33% 17%;
    --accent-foreground: 210 40% 98%;
    --destructive: 0 62% 30%;
    --destructive-foreground: 210 40% 98%;
    --border: 217 33% 17%;
    --input: 217 33% 17%;
    --ring: 224 76% 48%;
  }
}

@layer base {
  * {
    @apply border-border;
  }
  
  html {
    scroll-behavior: smooth;
  }
  
  body {
    background-color: var(--ds-background);
    color: var(--ds-text-primary);
    font-family: var(--ds-font-sans);
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  h1, h2, h3, h4, h5, h6,
  .font-display {
    font-family: var(--ds-font-sans);
  }

  /* Legacy inline styles set `outline: none`; restore a visible keyboard focus indicator for them. */
  [style*="outline: none"]:focus-visible,
  [style*="outline:none"]:focus-visible {
    outline: 2px solid var(--ds-focus) !important;
    outline-offset: 1px;
  }
}

@layer components {
  /* Type scale helpers for markup that cannot use the text-ds-* utilities. */
  .ds-page-title {
    font-size: 28px;
    font-weight: 500;
    line-height: 1.2;
    letter-spacing: -0.01em;
    color: var(--ds-text-primary);
  }

  .ds-section-heading {
    font-size: 18px;
    font-weight: 500;
    line-height: 1.3;
    color: var(--ds-text-primary);
  }

  .ds-component-heading {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--ds-text-primary);
  }

  .ds-body {
    font-size: 14px;
    font-weight: 400;
    line-height: 1.5;
    color: var(--ds-text-primary);
  }

  .ds-label {
    font-size: 13px;
    font-weight: 500;
    line-height: 1.35;
    color: var(--ds-text-primary);
  }

  .ds-helper {
    font-size: 12px;
    font-weight: 400;
    line-height: 1.4;
    color: var(--ds-text-secondary);
  }
}

@layer utilities {
  .font-display {
    font-family: var(--ds-font-sans);
  }

  .font-body {
    font-family: var(--ds-font-sans);
  }
}

@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }

  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}

/* Animations */
@keyframes fadeUp {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Scoped glow — use class .animate-pulse-glow; do not override Tailwind's animate-pulse */
@keyframes pulse-glow {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 8px rgba(34, 197, 94, 0.6);
  }
  50% {
    opacity: 0.7;
    box-shadow: 0 0 4px rgba(34, 197, 94, 0.3);
  }
}

@keyframes indeterminate {
  0% {
    transform: translateX(-100%) scaleX(0.4);
  }
  50% {
    transform: translateX(0%) scaleX(0.6);
  }
  100% {
    transform: translateX(100%) scaleX(0.4);
  }
}

@keyframes slideIn {
  from {
    opacity: 0;
    transform: translateX(-10px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

.animate-fade-up {
  animation: fadeUp 0.4s ease both;
}

.animate-fade-up-delay-1 {
  animation: fadeUp 0.4s ease both;
  animation-delay: 0.08s;
}

.animate-fade-up-delay-2 {
  animation: fadeUp 0.4s ease both;
  animation-delay: 0.14s;
}

.animate-fade-up-delay-3 {
  animation: fadeUp 0.4s ease both;
  animation-delay: 0.20s;
}

.animate-pulse-glow {
  animation: pulse-glow 2s ease-in-out infinite;
}

.animate-slide-in {
  animation: slideIn 0.3s ease both;
}

/* HR dashboard AI insights loading skeleton */
@keyframes hrAiInsightsSkeleton {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}

.hr-ai-insights-skeleton {
  animation: hrAiInsightsSkeleton 1.5s ease-in-out infinite;
}

/* Back link hover */
.back-link:hover {
  color: var(--ds-text-primary) !important;
}
```

## lib/design-tokens.ts

```
/**
 * Design system tokens (Asana-inspired enterprise direction).
 *
 * Raw values live in app/globals.css under the `--ds-*` custom properties; this module only references them,
 * so there is one source of truth for values. The `ds` namespace avoids the legacy tokens (`--surface`, `--accent`,
 * `--border-color`, shadcn `--primary`/`--border`/`--background`), which feature screens still read directly.
 *
 * Canonical token -> CSS custom property:
 *   --background        -> --ds-background          --text-primary   -> --ds-text-primary
 *   --surface           -> --ds-surface             --text-secondary -> --ds-text-secondary
 *   --surface-elevated  -> --ds-surface-elevated    --text-muted     -> --ds-text-muted
 *   --primary           -> --ds-primary             --border         -> --ds-border
 *   --on-primary        -> --ds-on-primary          --border-subtle  -> --ds-border-subtle
 *   --accent            -> --ds-accent
 */

const v = (name: string) => `var(--ds-${name})`;

export const dsColors = {
  background: v("background"),
  surface: v("surface"),
  "surface-elevated": v("surface-elevated"),
  "surface-hover": v("surface-hover"),
  "text-primary": v("text-primary"),
  "text-secondary": v("text-secondary"),
  "text-muted": v("text-muted"),
  primary: v("primary"),
  "primary-hover": v("primary-hover"),
  "on-primary": v("on-primary"),
  accent: v("accent"),
  "accent-hover": v("accent-hover"),
  border: v("border"),
  "border-subtle": v("border-subtle"),
  "border-strong": v("border-strong"),
  "border-control": v("border-control"),
  focus: v("focus"),
  coral: v("coral"),
  "coral-subtle": v("coral-subtle"),
  "coral-border": v("coral-border"),
  mint: v("mint"),
  "mint-subtle": v("mint-subtle"),
  "mint-border": v("mint-border"),
  lavender: v("lavender"),
  "lavender-subtle": v("lavender-subtle"),
  "lavender-border": v("lavender-border"),
  "lavender-text": v("lavender-text"),
  amber: v("amber"),
  "amber-subtle": v("amber-subtle"),
  "amber-border": v("amber-border"),
  success: v("success"),
  "success-subtle": v("success-subtle"),
  "success-border": v("success-border"),
  warning: v("warning"),
  "warning-subtle": v("warning-subtle"),
  "warning-border": v("warning-border"),
  error: v("error"),
  "error-subtle": v("error-subtle"),
  "error-border": v("error-border"),
  info: v("info"),
  "info-subtle": v("info-subtle"),
  "info-border": v("info-border"),
  overlay: v("overlay"),
} as const;

/** Tailwind `rounded-ds-*` keys. */
export const dsRadius = {
  "ds-control": v("radius-control"),
  "ds-button": v("radius-button"),
  "ds-panel": v("radius-panel"),
  "ds-popover": v("radius-popover"),
  "ds-modal": v("radius-modal"),
  "ds-badge": v("radius-badge"),
} as const;

/** Tailwind `shadow-ds-*` keys. Shadows are only for floating layers (menus, popovers, dialogs). */
export const dsShadow = {
  "ds-popover": v("shadow-popover"),
  "ds-dialog": v("shadow-dialog"),
} as const;

type DsFontSize = [fontSize: string, configuration: { lineHeight: string; fontWeight: string }];

/** Tailwind `text-ds-*` font-size keys (size, line-height, weight). */
export const dsFontSize: Record<
  "ds-page-title" | "ds-section" | "ds-heading" | "ds-body" | "ds-label" | "ds-meta",
  DsFontSize
> = {
  "ds-page-title": ["28px", { lineHeight: "1.2", fontWeight: "500" }],
  "ds-section": ["18px", { lineHeight: "1.3", fontWeight: "500" }],
  "ds-heading": ["14px", { lineHeight: "1.4", fontWeight: "600" }],
  "ds-body": ["14px", { lineHeight: "1.5", fontWeight: "400" }],
  "ds-label": ["13px", { lineHeight: "1.35", fontWeight: "500" }],
  "ds-meta": ["12px", { lineHeight: "1.4", fontWeight: "400" }],
};

export const dsFontFamily = {
  sans: v("font-sans"),
} as const;

/**
 * Spacing uses the Tailwind default scale, which already matches the 8px-derived system:
 * 1 = 4px, 2 = 8px, 3 = 12px, 4 = 16px, 6 = 24px, 8 = 32px. Avoid larger steps inside appraisal screens.
 */
export const dsSpace = { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 6: "24px", 8: "32px" } as const;

/** Motion: use Tailwind duration-100 (hover/focus), duration-150/200 (menus, dialogs, tabs). */
export const dsMotion = {
  fast: v("duration-fast"),
  base: v("duration-base"),
  slow: v("duration-slow"),
  easing: v("ease"),
} as const;

/** Tailwind theme extension consumed by tailwind.config.ts. */
export const dsTailwindTheme = {
  colors: { ds: dsColors },
  borderRadius: dsRadius,
  boxShadow: dsShadow,
  fontSize: dsFontSize,
} as const;

/** tailwind-merge extension so `rounded-ds-*`, `shadow-ds-*` and `text-ds-*` sizes merge with overrides correctly. */
export const dsTwMergeExtension = {
  extend: {
    classGroups: {
      rounded: [{ rounded: Object.keys(dsRadius) }],
      shadow: [{ shadow: Object.keys(dsShadow) }],
      "font-size": [{ text: Object.keys(dsFontSize) }],
    },
  },
};

/** Inline-style helpers for components that use `style={{ ... }}`. */
export const ds = {
  color: dsColors,
  radius: {
    control: v("radius-control"),
    button: v("radius-button"),
    panel: v("radius-panel"),
    popover: v("radius-popover"),
    modal: v("radius-modal"),
    badge: v("radius-badge"),
  },
  shadow: { popover: v("shadow-popover"), dialog: v("shadow-dialog") },
  font: dsFontFamily,
  space: dsSpace,
  motion: dsMotion,
} as const;
```

## components/ui/button.tsx

```
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/utils/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-ds-button text-sm font-medium ring-offset-ds-background transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-ds-primary text-ds-on-primary hover:bg-ds-primary-hover",
        destructive: "bg-ds-error text-ds-on-primary hover:opacity-90",
        outline: "border border-ds-border-strong bg-ds-background text-ds-text-primary hover:bg-ds-surface",
        secondary: "bg-ds-surface text-ds-text-primary hover:bg-ds-surface-hover",
        ghost: "text-ds-text-primary hover:bg-ds-surface",
        link: "text-ds-text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3",
        lg: "h-11 px-8",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
```

## components/ui/input.tsx

```
import * as React from "react";
import { cn } from "@/utils/cn";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-ds-control border border-ds-border-control bg-ds-background px-3 py-2 text-sm text-ds-text-primary ring-offset-ds-background transition-colors duration-100 file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-ds-text-muted hover:border-ds-text-secondary focus-visible:border-ds-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ds-focus disabled:cursor-not-allowed disabled:bg-ds-surface disabled:opacity-60 aria-[invalid=true]:border-ds-error",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
```

## components/ui/card.tsx

```
import * as React from "react";
import { cn } from "@/utils/cn";

const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "rounded-ds-panel border border-ds-border bg-ds-surface-elevated text-ds-text-primary",
      className
    )}
    {...props}
  />
));
Card.displayName = "Card";

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn("text-ds-section text-ds-text-primary", className)}
    {...props}
  />
));
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-[13px] leading-[1.45] text-ds-text-secondary", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
));
CardContent.displayName = "CardContent";

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
));
CardFooter.displayName = "CardFooter";

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
```

## components/ui/table.tsx

```
import * as React from "react";
import { cn } from "@/utils/cn";

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement>
>(({ className, ...props }, ref) => (
  <div className="relative w-full overflow-auto">
    <table
      ref={ref}
      className={cn("w-full caption-bottom text-sm", className)}
      {...props}
    />
  </div>
));
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn("[&_tr]:border-b [&_tr]:border-ds-border [&_tr:hover]:bg-transparent", className)} {...props} />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t border-ds-border bg-ds-surface font-medium [&>tr]:last:border-b-0",
      className
    )}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b border-ds-border transition-colors duration-100 hover:bg-ds-surface data-[state=selected]:bg-ds-surface",
      className
    )}
    {...props}
  />
));
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-10 px-4 text-left align-middle text-xs font-medium text-ds-text-secondary [&:has([role=checkbox])]:pr-0",
      className
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn("px-4 py-3 align-middle [&:has([role=checkbox])]:pr-0", className)}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-xs text-ds-text-secondary", className)}
    {...props}
  />
));
TableCaption.displayName = "TableCaption";

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
```

## components/ui/status-badge.tsx

```
"use client";

import { cn } from "@/lib/utils";
import { statusConfig as appraisalStatusConfig, statusToneClasses, type StatusTone } from "@/lib/appraisal-status-display";

type Status = 
  | "draft" 
  | "pending" 
  | "self_submitted" 
  | "manager_in_review" 
  | "manager_completed" 
  | "employee_acknowledged" 
  | "hr_in_review" 
  | "complete" 
  | "closed"
  | "open";

interface StatusBadgeProps {
  status: string;
  className?: string;
}

const toneClasses = statusToneClasses;

const statusConfig: Record<string, { tone: StatusTone; label: string }> = {
  ...appraisalStatusConfig,
  draft: { tone: "neutral", label: "Draft" },
  pending: { tone: "warning", label: "Pending" },
  self_submitted: { tone: "warning", label: "Self Submitted" },
  manager_in_review: { tone: "warning", label: "In Review" },
  manager_completed: { tone: "success", label: "Manager Completed" },
  employee_acknowledged: { tone: "success", label: "Acknowledged" },
  hr_in_review: { tone: "warning", label: "HR Review" },
  complete: { tone: "success", label: "Complete" },
  closed: { tone: "neutral", label: "Closed" },
  open: { tone: "success", label: "Open" },
};

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const config = statusConfig[status] ?? {
    tone: "neutral" as const,
    label: status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  };
  const tone = toneClasses[config.tone];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-ds-badge border px-1.5 py-0.5 text-xs font-medium leading-4",
        tone.badge,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} aria-hidden="true" />
      {config.label}
    </span>
  );
}
```

## components/ui/dialog.tsx

```
"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-ds-overlay duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    showClose?: boolean;
  }
>(({ className, children, showClose = true, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border border-ds-border bg-ds-surface-elevated p-6 text-ds-text-primary shadow-ds-dialog duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-ds-modal",
        className
      )}
      {...props}
    >
      {children}
      {showClose ? (
        <DialogPrimitive.Close className="absolute right-4 top-4 rounded-[4px] p-0.5 text-ds-text-secondary ring-offset-ds-background transition-colors duration-100 hover:bg-ds-surface hover:text-ds-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus focus-visible:ring-offset-2 disabled:pointer-events-none">
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      ) : null}
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-ds-section text-ds-text-primary", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm leading-[1.5] text-ds-text-secondary", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
```

## lib/appraisal-status-display.ts

```
/**
 * neutral = draft/closed, progress = lavender (active work), warning = amber (pending/waiting),
 * success = mint (complete), attention = coral (problem/overdue), info = blue-gray (informational only).
 */
export type StatusTone = "neutral" | "info" | "progress" | "warning" | "success" | "attention";

export const statusToneClasses: Record<StatusTone, { badge: string; dot: string }> = {
  neutral: { badge: "border-ds-border bg-ds-surface text-ds-text-secondary", dot: "bg-ds-text-muted" },
  info: { badge: "border-ds-info-border bg-ds-info-subtle text-ds-info", dot: "bg-ds-info" },
  progress: { badge: "border-ds-lavender-border bg-ds-lavender-subtle text-ds-lavender-text", dot: "bg-ds-lavender" },
  warning: { badge: "border-ds-warning-border bg-ds-warning-subtle text-ds-warning", dot: "bg-ds-amber" },
  success: { badge: "border-ds-success-border bg-ds-success-subtle text-ds-success", dot: "bg-ds-mint" },
  attention: { badge: "border-ds-error-border bg-ds-error-subtle text-ds-error", dot: "bg-ds-coral" },
};

/** Same tones for components that style with `style={{ ... }}`. */
export const statusToneStyle: Record<StatusTone, { bg: string; border: string; color: string; dot: string }> = {
  neutral: { bg: "var(--ds-surface)", border: "var(--ds-border)", color: "var(--ds-text-secondary)", dot: "var(--ds-text-muted)" },
  info: { bg: "var(--ds-info-subtle)", border: "var(--ds-info-border)", color: "var(--ds-info)", dot: "var(--ds-info)" },
  progress: { bg: "var(--ds-lavender-subtle)", border: "var(--ds-lavender-border)", color: "var(--ds-lavender-text)", dot: "var(--ds-lavender)" },
  warning: { bg: "var(--ds-warning-subtle)", border: "var(--ds-warning-border)", color: "var(--ds-warning)", dot: "var(--ds-amber)" },
  success: { bg: "var(--ds-success-subtle)", border: "var(--ds-success-border)", color: "var(--ds-success)", dot: "var(--ds-mint)" },
  attention: { bg: "var(--ds-error-subtle)", border: "var(--ds-error-border)", color: "var(--ds-error)", dot: "var(--ds-coral)" },
};

export const statusConfig: Record<string, { tone: StatusTone; label: string }> = {
  DRAFT: { tone: "neutral", label: "Draft" },
  PENDING_APPROVAL: { tone: "warning", label: "Pending Approval" },
  IN_PROGRESS: { tone: "progress", label: "In progress" },
  SELF_ASSESSMENT: { tone: "progress", label: "Self Assessment" },
  SUBMITTED: { tone: "success", label: "Submitted" },
  MANAGER_REVIEW: { tone: "warning", label: "Manager Review" },
  PENDING_SIGNOFF: { tone: "warning", label: "Pending Sign-off" },
  HOD_REVIEW: { tone: "warning", label: "HOD Review (legacy)" },
  HR_REVIEW: { tone: "warning", label: "HR Review" },
  COMPLETE: { tone: "success", label: "Complete" },
  CANCELLED: { tone: "neutral", label: "Cancelled" },
};
```

## lib/midyear-display.ts

```
/**
 * Presentation of the formal Mid-Year Review state, shared by the check-ins banner and the
 * appraisal header. Read-only: nothing here changes the review or the appraisal.
 */

import { isFormalReviewMode, type MidyearConfig } from "@/lib/midyear-config";
import type { StatusTone } from "@/lib/appraisal-status-display";
import type { MidyearRevision } from "@/types/checkins";

export interface FormalReviewLike {
  status: string;
  review_mode?: string | null;
}

/** The revision in progress on a reopened review: the latest one, while it is open and the review is not complete. */
export function openMidyearRevision(
  review: { status: string; midyear_revisions?: MidyearRevision[] | null } | null | undefined
): MidyearRevision | null {
  if (!review || review.status === "COMPLETE" || review.status === "CANCELLED") return null;
  const revisions = review.midyear_revisions ?? [];
  const latest = revisions[revisions.length - 1];
  return latest && latest.completed_at == null ? latest : null;
}

type TimelineReview = {
  status: string;
  employee_submitted_at: string | null;
  manager_reviewed_at: string | null;
  updated_at: string;
  midyear_revisions?: MidyearRevision[] | null;
  original_manager_reviewed_at?: string | null;
  responses?: Array<{ updated_at?: string | null }>;
  competency_ratings?: Array<{ updated_at?: string | null }>;
};

export interface MidyearReviewTimeline {
  /** The first manager submission; null only when a reopened review was resubmitted and its history is unavailable. */
  managerSubmittedAt: string | null;
  /** The latest manager save after that submission; null when there was none. */
  lastRevisedAt: string | null;
  completedAt: string | null;
  /** completedAt is the completion of a reopened review. */
  revisedCompletion: boolean;
}

const time = (value: string | null | undefined) => (value ? Date.parse(value) : NaN);

/**
 * Manager-review timestamps of a formal review, or null before the manager first submits.
 *
 * - Once the employee has submitted, only manager saves write the response and competency rows,
 *   so their updated_at marks manager activity. check_ins.updated_at is used only while the review
 *   is active, because COMPLETE and reopen also write it.
 * - manager_reviewed_at is rewritten when a reopened review is submitted again; the first
 *   submission then comes from original_manager_reviewed_at (audit trail).
 */
export function midyearReviewTimeline(review: TimelineReview): MidyearReviewTimeline | null {
  if (!review.manager_reviewed_at) return null;
  const revisions = review.midyear_revisions ?? [];
  const firstReopen = time(revisions[0]?.reopened_at);
  const latestReopen = time(revisions[revisions.length - 1]?.reopened_at);
  const resubmitted = time(review.manager_reviewed_at) > firstReopen;
  const original = review.original_manager_reviewed_at;
  const managerSubmittedAt = !resubmitted ? review.manager_reviewed_at : original && time(original) < firstReopen ? original : null;

  const employeeSubmitted = time(review.employee_submitted_at);
  const activity = [...(review.responses ?? []), ...(review.competency_ratings ?? [])]
    .map((r) => r.updated_at)
    .filter((t): t is string => time(t) > employeeSubmitted);
  activity.push(review.manager_reviewed_at);
  const active = review.status === "EMPLOYEE_SUBMITTED" || review.status === "MANAGER_REVIEWED";
  if (active && time(review.updated_at) > employeeSubmitted && !(time(review.updated_at) <= latestReopen)) {
    activity.push(review.updated_at);
  }
  const latest = activity.reduce((a, b) => (time(b) > time(a) ? b : a));
  const lastRevisedAt = managerSubmittedAt == null || time(latest) > time(managerSubmittedAt) ? latest : null;

  const latestRevision = revisions[revisions.length - 1];
  const complete = review.status === "COMPLETE";
  const revisedCompletion = complete && latestRevision?.completed_at != null;
  return {
    managerSubmittedAt,
    lastRevisedAt,
    completedAt: !complete ? null : revisedCompletion ? latestRevision!.completed_at : review.updated_at,
    revisedCompletion,
  };
}

/** Expects check-ins newest first (as the check-ins API returns them). */
export function pickCurrentFormalReview<T extends FormalReviewLike>(checkIns: T[]): T | null {
  const formal = checkIns.filter((c) => isFormalReviewMode(c.review_mode));
  return formal.find((c) => c.status !== "CANCELLED") ?? formal[0] ?? null;
}

/** A live review keeps the mode it was created with; otherwise the cycle setting applies. */
export function isMidyearScored(review: FormalReviewLike | null, midyear: Pick<MidyearConfig, "scoringEnabled">): boolean {
  return review && review.status !== "CANCELLED" ? review.review_mode === "FORMAL_SCORED" : midyear.scoringEnabled;
}

export type MidyearSubStatusState = "NOT_STARTED" | "EMPLOYEE_INPUT" | "MANAGER_REVIEW" | "COMPLETE";

export const MIDYEAR_SUB_STATUS: Record<MidyearSubStatusState, { label: string; tone: StatusTone }> = {
  NOT_STARTED: { label: "Not started", tone: "neutral" },
  EMPLOYEE_INPUT: { label: "Employee input", tone: "warning" },
  MANAGER_REVIEW: { label: "Manager review", tone: "progress" },
  COMPLETE: { label: "Complete", tone: "success" },
};

/**
 * MANAGER_REVIEWED still waits on the manager (completion), so it stays in Manager review.
 * A cancelled review is not in effect and has to be started again, so it reads as Not started.
 */
export function midyearSubStatusState(review: FormalReviewLike | null): MidyearSubStatusState {
  switch (review?.status) {
    case "OPEN":
      return "EMPLOYEE_INPUT";
    case "EMPLOYEE_SUBMITTED":
    case "MANAGER_REVIEWED":
      return "MANAGER_REVIEW";
    case "COMPLETE":
      return "COMPLETE";
    default:
      return "NOT_STARTED";
  }
}

/** Fired by the check-ins tab after it reloads, so the header follows the same data without a page refresh. */
export const MIDYEAR_REVIEW_UPDATED_EVENT = "midyear-review-updated";

export interface MidyearReviewUpdatedDetail {
  appraisalId: string;
  review: FormalReviewLike | null;
}
```

## lib/team-status-summary.ts

```
import type { StatusTone } from "@/lib/appraisal-status-display";

export type TeamStatusBucketKey = "draft" | "pending" | "in_progress" | "complete";

export interface TeamStatusBucket {
  key: TeamStatusBucketKey;
  label: string;
  tone: StatusTone;
  count: number;
}

/** Aggregate counts only; never carries appraisal ids, employee ids or names. */
export interface TeamStatusSummary {
  directReportCount: number;
  appraisalCount: number;
  buckets: TeamStatusBucket[];
}

const BUCKETS: ReadonlyArray<{ key: TeamStatusBucketKey; label: string; tone: StatusTone; statuses: string[] }> = [
  { key: "draft", label: "Draft", tone: "neutral", statuses: ["DRAFT"] },
  {
    key: "pending",
    label: "Pending",
    tone: "warning",
    statuses: ["PENDING_APPROVAL", "SUBMITTED", "MANAGER_REVIEW", "HOD_REVIEW", "PENDING_SIGNOFF", "HR_REVIEW"],
  },
  { key: "in_progress", label: "In Progress", tone: "progress", statuses: ["IN_PROGRESS", "SELF_ASSESSMENT"] },
  { key: "complete", label: "Complete", tone: "success", statuses: ["COMPLETE"] },
];

export function teamStatusBucket(status: string | null | undefined): TeamStatusBucketKey | null {
  const s = (status ?? "").trim().toUpperCase();
  return BUCKETS.find((b) => b.statuses.includes(s))?.key ?? null;
}

/** Returns null when the employee has no direct reports, so no summary is shown. */
export function summarizeTeamStatuses(
  directReportCount: number,
  statuses: ReadonlyArray<string | null | undefined>
): TeamStatusSummary | null {
  if (directReportCount <= 0) return null;
  const counts = new Map<TeamStatusBucketKey, number>();
  for (const status of statuses) {
    const key = teamStatusBucket(status);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return {
    directReportCount,
    appraisalCount: statuses.length,
    buckets: BUCKETS.filter((b) => (counts.get(b.key) ?? 0) > 0).map((b) => ({
      key: b.key,
      label: b.label,
      tone: b.tone,
      count: counts.get(b.key) ?? 0,
    })),
  };
}

export function formatTeamSummary(summary: TeamStatusSummary): string {
  if (summary.appraisalCount === 0) {
    return `Team: ${summary.directReportCount} direct ${summary.directReportCount === 1 ? "report" : "reports"}`;
  }
  const head = `Team: ${summary.appraisalCount} ${summary.appraisalCount === 1 ? "appraisal" : "appraisals"}`;
  return [head, ...summary.buckets.map((b) => `${b.count} ${b.label}`)].join(" · ");
}
```

## components/appraisal/AppraisalWorkflowSteps.tsx

```
import type { ReactNode } from "react";

export const WORKFLOW_STEPS = [
  { status: "DRAFT", label: "Draft", short: "1" },
  { status: "PENDING_APPROVAL", label: "Approval", short: "2" },
  { status: "IN_PROGRESS", label: "In progress", short: "3" },
  { status: "SELF_ASSESSMENT", label: "Self Assessment", short: "4" },
  { status: "MANAGER_REVIEW", label: "Manager Review", short: "5" },
  { status: "PENDING_SIGNOFF", label: "Sign-off", short: "6" },
  { status: "HR_REVIEW", label: "HR Review", short: "7" },
  { status: "COMPLETE", label: "Complete", short: "8" },
] as const;

interface AppraisalWorkflowStepsProps {
  currentStepIndex: number;
  /** Milestone within the In progress stage (e.g. the Mid-Year Review). It is not a workflow stage. */
  inProgressMilestone?: ReactNode;
}

export function AppraisalWorkflowSteps({ currentStepIndex, inProgressMilestone }: AppraisalWorkflowStepsProps) {
  const hasMilestone = inProgressMilestone != null;
  return (
    <ol
      className={`mb-4 flex w-full ${hasMilestone ? "items-start" : "items-center"} gap-2 overflow-x-auto`}
      aria-label="Appraisal workflow"
    >
      {WORKFLOW_STEPS.map((step, i) => {
        const isCompleted = i < currentStepIndex;
        const isCurrent = i === currentStepIndex;
        const node = (
          <span className="flex shrink-0 items-center gap-1.5" aria-current={isCurrent ? "step" : undefined}>
            <span
              className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${
                isCurrent
                  ? "bg-ds-accent text-ds-on-primary"
                  : isCompleted
                    ? "bg-ds-surface text-ds-text-primary"
                    : "border border-ds-border text-ds-text-muted"
              }`}
            >
              {isCompleted ? "✓" : step.short}
            </span>
            <span
              className={`whitespace-nowrap text-xs ${
                isCurrent ? "font-semibold text-ds-text-primary" : isCompleted ? "font-medium text-ds-text-secondary" : "text-ds-text-secondary"
              }`}
            >
              {step.label}
            </span>
          </span>
        );
        const connector =
          i < WORKFLOW_STEPS.length - 1 ? (
            <span className={`h-px min-w-3 flex-1 ${isCompleted ? "bg-ds-text-muted" : "bg-ds-border"}`} aria-hidden="true" />
          ) : null;

        if (hasMilestone && step.status === "IN_PROGRESS") {
          // The li's width comes from the row, so the label never widens it; past 16rem the label wraps.
          return (
            <li key={step.status} className="flex min-w-0 flex-1 flex-col last:flex-none">
              <span className="flex items-center gap-2">
                {node}
                {connector}
              </span>
              <span className="mt-1 block w-max max-w-[16rem]" data-in-progress-milestone>
                {inProgressMilestone}
              </span>
            </li>
          );
        }

        return (
          <li key={step.status} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
            {node}
            {connector}
          </li>
        );
      })}
    </ol>
  );
}
```

## components/ui/review-type-badge.tsx

```
"use client";

import { cn } from "@/lib/utils";

type ReviewType = "mid_year" | "annual" | "quarterly" | "q1" | "q2" | "q3" | "q4";

interface ReviewTypeBadgeProps {
  type: string;
  className?: string;
}

const typeLabels: Record<string, string> = {
  mid_year: "Mid Year",
  annual: "Annual",
  quarterly: "Quarterly",
  q1: "Q1",
  q2: "Q2",
  q3: "Q3",
  q4: "Q4",
};

export function ReviewTypeBadge({ type, className }: ReviewTypeBadgeProps) {
  const normalizedType = type.toLowerCase().replace(/\s+/g, "_");
  const label =
    typeLabels[normalizedType] ?? type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-ds-badge border border-ds-border bg-ds-background px-1.5 py-0.5 text-xs font-medium leading-4 text-ds-text-secondary",
        className
      )}
    >
      {label}
    </span>
  );
}
```

## components/admin/admin-shared.tsx status map excerpt

```
export const statusStyles: Record<string, { bg: string; text: string; border: string; dot: string }> = {
  draft: { bg: "#f3f3f3", text: "#646f79", border: "#e7e7e7", dot: "#646f79" },
  open: { bg: "#ecfdf5", text: "#2e7d4f", border: "#bbf0d9", dot: "#34d399" },
  closed: { bg: "#f3f3f3", text: "#646f79", border: "#e7e7e7", dot: "#8b949e" },
};
```

## app/admin/360/page.tsx status map excerpt

```
/** Status pill: Completed=green, In Progress=blue, Pending=amber, Not Started/else=grey; Active=green, Closed=grey */
function statusPillStyle(status: string, isCycle = false): React.CSSProperties {
  const s = (status || "").toLowerCase();
  if (isCycle) {
    if (s === "active") return { background: "#ecfdf5", color: "#2e7d4f", border: "1px solid #bbf0d9" };
    return { background: "#f3f3f3", color: "#646f79", border: "1px solid #e7e7e7" };
  }
  if (s === "completed") return { background: "#ecfdf5", color: "#2e7d4f", border: "1px solid #bbf0d9" };
  if (s === "in progress") return { background: "#f5f3ff", color: "#6d28d9", border: "1px solid #e2d9fd" };
  if (s === "pending") return { background: "#fffbeb", color: "#8a5a00", border: "1px solid #fbe3a1" };
  return { background: "#f3f3f3", color: "#646f79", border: "1px solid #e7e7e7" };
}

function typePillStyle(type: string): React.CSSProperties {
  const t = (type || "").toUpperCase();
  if (t === "SELF") return { background: "#f3f3f3", color: "#2b2d31", border: "1px solid #e7e7e7" };
  if (t === "PEER") return { background: "#f3f3f3", color: "#2b2d31", border: "1px solid #e7e7e7" };
  if (t === "DIRECT_REPORT") return { background: "#f3f3f3", color: "#2b2d31", border: "1px solid #e7e7e7" };
  if (t === "MANAGER") return { background: "#f3f3f3", color: "#2b2d31", border: "1px solid #e7e7e7" };
  return { background: "#f3f3f3", color: "#646f79", border: "1px solid #e7e7e7" };
}

function reviewerChipColor(status: string): string {
  const s = (status || "").toLowerCase();
  if (s === "completed") return "#2e7d4f";
  if (s === "in progress") return "#0d0e10";
  if (s === "pending") return "#8a5a00";
  return "#646f79";
}


/** Row-level aggregate from reviewer rows */
function aggregateParticipantStatus(p: ParticipantAssignment): "Completed" | "In Progress" | "Pending" {
  const reviewers = p.reviewers ?? [];
  if (reviewers.length === 0) return "Pending";
  const norm = (s: string) => (s || "").toLowerCase().replace(/\s+/g, " ");
  const isDone = (r: AssignmentReviewer) => {
    const t = norm(r.status);
    return t === "completed" || t === "submitted";
  };
  const isInProgress = (r: AssignmentReviewer) => {
    const t = norm(r.status);
    return t === "in progress" || t === "in_progress";
  };
  if (reviewers.every(isDone)) return "Completed";
  if (reviewers.some(isDone) || reviewers.some(isInProgress)) return "In Progress";
  return "Pending";
}

function ParticipantRowStatusPill({ status }: { status: "Completed" | "In Progress" | "Pending" }) {
  const cfg =
    status === "Completed"
      ? { dot: "bg-ds-mint", cls: "bg-ds-success-subtle text-ds-success" }
      : status === "In Progress"
        ? { dot: "bg-ds-lavender", cls: "bg-ds-lavender-subtle text-ds-lavender-text" }
        : { dot: "bg-ds-amber", cls: "bg-ds-warning-subtle text-ds-warning" };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-ds-badge px-2.5 py-0.5 text-xs font-semibold",
        cfg.cls
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", cfg.dot)} />
      {status}
    </span>
  );
}

function StatusPill({ status }: { status: string }) {
  const normalized = (status || "").toUpperCase().replace(/\s+/g, "_");
  const map: Record<string, { label: string; className: string }> = {
    SUBMITTED: { label: "Submitted", className: "bg-ds-success-subtle border-ds-success-border text-ds-success" },
    IN_PROGRESS: { label: "In progress", className: "bg-ds-lavender-subtle border-ds-lavender-border text-ds-lavender-text" },
    COMPLETED: { label: "Completed", className: "bg-ds-success-subtle border-ds-success-border text-ds-success" },
    PENDING: { label: "Pending", className: "bg-ds-surface border-ds-border text-ds-text-secondary" },
    NOT_STARTED: { label: "Not started", className: "bg-ds-surface border-ds-border text-ds-text-secondary" },
  };
  const s = map[normalized] ?? map.PENDING;
  return (
    <span className={cn("inline-flex items-center px-2.5 py-1 rounded-ds-badge border text-[10px] font-semibold", s.className)}>
      {s.label}
    </span>
  );
```

## components/appraisal/checkins/ActiveCheckInCard.tsx status map excerpt

```
const STATUS_STYLES: Record<string, { bg: string; border: string; text: string; dot: string; label: string }> = {
  ON_TRACK: { bg: "#ecfdf5", border: "#bbf0d9", text: "#2e7d4f", dot: "#34d399", label: "On track" },
  AT_RISK: { bg: "#fffbeb", border: "#fbe3a1", text: "#8a5a00", dot: "#fbbf24", label: "At risk" },
  BEHIND: { bg: "#fef2f2", border: "#fbd5d5", text: "#b42318", dot: "#f87171", label: "Behind" },
  COMPLETE: { bg: "#ecfdf5", border: "#bbf0d9", text: "#2e7d4f", dot: "#34d399", label: "Complete" },
};
```

