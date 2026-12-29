import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { clearSession, loadSession, saveSession } from "./api";
import { clearReminders } from "./reminders";

const Ctx = createContext<{ state: "loading" | "in" | "out"; signIn: (token: string) => Promise<void>; signOut: () => Promise<void> }>(null!);
export const useSession = () => useContext(Ctx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"loading" | "in" | "out">("loading");
  useEffect(() => { loadSession().then((t) => setState(t ? "in" : "out"), () => setState("out")); }, []);
  return (
    <Ctx.Provider value={{
      state,
      signIn: async (t) => { await saveSession(t); setState("in"); },
      signOut: async () => { await clearSession(); await clearReminders(); setState("out"); },
    }}>{children}</Ctx.Provider>
  );
}
