import { to } from "./to";

export interface Guide { url: string; title: string; description: string; order: number }

const files = import.meta.glob<{ frontmatter: Omit<Guide, "url"> }>("./pages/guides/*.md", { eager: true });
export const guides: Guide[] = Object.entries(files)
  .map(([file, f]) => ({ ...f.frontmatter, url: to(`/guides/${file.split("/").at(-1)!.replace(".md", "")}/`) }))
  .sort((a, b) => a.order - b.order);
