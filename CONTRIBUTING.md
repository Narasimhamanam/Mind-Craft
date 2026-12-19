# Contributing to Mindcraft

Thanks for helping improve Mindcraft!

## Local Setup

1. Fork and clone the repository.
2. Copy the environment templates and fill in your local values (never commit real `.env` files):
   - `backend/.env.example` → `backend/.env`
   - `frontend-react/.env.example` → `frontend-react/.env`
3. Install dependencies with `pnpm` and follow [LOCAL_DEVELOPMENT.md](./LOCAL_DEVELOPMENT.md):
   ```bash
   cd backend && pnpm install && pnpm prisma generate && pnpm prisma db push && pnpm dev
   cd frontend-react && pnpm install && pnpm dev
   ```

## Claiming an Issue

- Comment on an open issue to claim it before opening a PR (look for `good first issue` or `help wanted` labels).
- Check whether the issue notes a Prisma schema migration so you can coordinate if another PR also adds a migration.

## Branch Naming

- Bug fixes: `fix/<short-description>`
- Features / enhancements: `feat/<short-description>`
- Performance: `perf/<short-description>`
- Documentation / chores: `docs/<short-description>` or `chore/<short-description>`

## Verification Before Opening a PR

```bash
# Backend tests
cd backend && pnpm test

# Frontend lint, tests, and production build
cd frontend-react && pnpm lint && pnpm test && pnpm build
```

Keep PRs focused on a single issue, include regression tests for bug fixes, and attach before/after screenshots for UI changes.

## License

By contributing, you agree that your contributions will be licensed under the repository's [MIT License](./LICENSE).
