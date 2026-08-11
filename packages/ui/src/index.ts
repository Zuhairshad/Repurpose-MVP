/**
 * Owner: Session C (agent/product).
 *
 * Design system: tokens (color, spacing, type, radii, elevation), primitives,
 * and shared components. Session C builds this out; Session A only ships the
 * marker so B/A can import safely at build time.
 *
 * No branding, marks, or copy from Repurpose.io — original visuals only.
 */
export const UI_PACKAGE_MARKER = "session-c-owns-this" as const;

export const productTokens = {
  color: {
    canvas: "#f5f4f0",
    surface: "#ffffff",
    surfaceMuted: "#eceae4",
    ink: "#191916",
    inkMuted: "#626159",
    border: "#d8d5cd",
    accent: "#b54722",
    accentHover: "#913719",
    focus: "#165dbe",
    success: "#2f6b4f",
    warning: "#8a5b12",
    danger: "#a33424",
    info: "#315d88",
  },
  radius: {
    small: "4px",
    medium: "8px",
    large: "12px",
  },
  layout: {
    rail: "248px",
    content: "1320px",
  },
} as const;

export type ProductStatusTone = "neutral" | "success" | "warning" | "danger" | "info";
