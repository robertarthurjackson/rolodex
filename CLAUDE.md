# Rolodex Public

Public, anyone-can-use Rolodex: keep what you read and draw on it. Static PWA in `docs/` (no server; cards in IndexedDB/localStorage). Separate from the owner's personal Rolodex (`~/projects/rolodex`, :8098) — leave that one alone.

- Live: https://robroth.ca/rolodex/ — GitHub Pages from `main` `/docs`, repo robertarthurjackson/rolodex (public, MIT).
- Deploy: commit on main, then the secrets deputy pushes with the `github-admin-token` secret (`~/.git-credentials` token can't create repos/Pages).
- Claude: default path needs no key (opens claude.ai/new?q=, copies prompt, user pastes the answer back); API key is optional "Automatic mode".
- Screenshots: real time via /tmp/rolodex-ghost/cdp.mjs; `--virtual-time-budget` fakes a "ghost card" mid-spin.
- Never revert commits or drop data without asking the owner.
