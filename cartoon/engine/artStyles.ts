export const CARTOON_ART_STYLES = [
  "clean", "graphite", "chalk", "notebook", "kraft", "ink",
  "crayon", "blueprint", "halftone", "collage",
] as const;

export type CartoonArtStyle = typeof CARTOON_ART_STYLES[number];

export const CARTOON_ART_STYLE_LABELS: Record<CartoonArtStyle, string> = {
  clean: "Clean Cartoon",
  graphite: "Graphite Sketch",
  chalk: "Chalkboard",
  notebook: "Notebook",
  kraft: "Kraft Paper",
  ink: "Ink Illustration",
  crayon: "Crayon",
  blueprint: "Blueprint",
  halftone: "Retro Halftone",
  collage: "Paper Collage",
};
