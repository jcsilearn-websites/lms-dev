# Demo notes (Step 19)

- Restart `pnpm dev` after pulling; run `pnpm db:migrate` (0107 photos). Add `MFA_ENFORCEMENT=off` to the ROOT `.env` (local only; production refuses it).
- Show several roles in SEPARATE browser profiles or private windows: tabs of one browser share one session cookie. A tab that sees a different person reloads itself and says so.
- The demo principal signs in with the demo password, no second step. Any role can change their photo under Settings > My account.
- `pnpm demo:enrich --slug demo-nilgiri` adds profile details and the logo-blue college colour.
