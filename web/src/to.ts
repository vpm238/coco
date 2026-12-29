/** Turns "/guides/" into the right address when the site lives in a folder. */
export const to = (path: string) => import.meta.env.BASE_URL.replace(/\/$/, "") + path;
