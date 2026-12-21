export type ThemeId = "paper" | "harbor" | "midnight" | "grove";

export type ThemeConfig = {
  id: ThemeId;
  name: string;
  description: string;
  stylesheet: string;
};

export const THEMES: ThemeConfig[] = [
  {
    id: "paper",
    name: "Paper",
    description: "Warm paper background with copper actions.",
    stylesheet: "/styles/themes/paper.css",
  },
  {
    id: "harbor",
    name: "Harbor",
    description: "Cool gray surfaces with a blue action color.",
    stylesheet: "/styles/themes/harbor.css",
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Dark surfaces for low-light operator work.",
    stylesheet: "/styles/themes/midnight.css",
  },
  {
    id: "grove",
    name: "Grove",
    description: "Soft green surfaces with a forest action color.",
    stylesheet: "/styles/themes/grove.css",
  },
];

export const DEFAULT_THEME: ThemeId = "paper";

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function themeById(id: string | null | undefined): ThemeConfig {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}
