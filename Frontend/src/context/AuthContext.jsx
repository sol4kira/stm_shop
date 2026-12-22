import { createContext, useContext } from "react";

const AuthContext = createContext(null);

export function AuthProvider({ user, children }) {
  return <AuthContext.Provider value={user}>{children}</AuthContext.Provider>;
}

// The provider and its hook live together so consumers import one module.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const user = useContext(AuthContext);
  if (!user) throw new Error("useAuth must be used within AuthProvider");
  return user;
}
