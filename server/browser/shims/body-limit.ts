// Safari can't re-wrap a request body, and a page has no strangers to protect itself from.
export const bodyLimit = () => (_c: unknown, next: () => Promise<void>) => next();
