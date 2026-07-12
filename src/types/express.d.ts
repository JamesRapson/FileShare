// Augments Express's Request type with the authenticated user populated by the
// loadUser middleware (see src/auth.ts).

declare global {
  namespace Express {
    interface Request {
      user?: { email: string; name: string; picture: string } | null;
    }
  }
}

export {};
