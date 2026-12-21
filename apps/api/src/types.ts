export type UserRole = "visitor" | "operator" | "admin";

export interface AuthClaims {
  sub: string;
  email: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthClaims;
    }
  }
}
