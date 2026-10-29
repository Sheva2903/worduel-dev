# Style guide

- Validate untrusted values at the boundary, then pass typed values inward without repeating validation.
- Avoid `any`; use type inference where it keeps the code clear.
- Keep simple logic at its call site. Extract a helper when it is reused or gives a complex operation a clear name.
- Prefer early returns for guard conditions. Add comments for non-obvious constraints, not for code that explains itself.

# Checks

- Run `npm run typecheck` from the repository root after TypeScript changes.
- Run `npm run build:server` when changing the server.
