import { createContext } from "react";

// The raw context object, in its own file (not AuthContext.jsx) so that
// file only exports the AuthProvider component - fast-refresh friendly,
// same reasoning as useAuth living in its own hooks/useAuth.js file.
export const AuthContext = createContext(null);
