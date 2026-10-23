---
bootstrapped_at: 2026-10-23T13:52:27Z
starter_id: 10x-astro-starter
starter_name: "10x Astro Starter (Astro + Supabase + Cloudflare)"
project_name: sds
language_family: js
package_manager: npm
cwd_strategy: git-clone
bootstrapper_confidence: first-class
phase_3_status: ok
audit_command: "npm audit --json"
---

## Hand-off

```yaml
starter_id: 10x-astro-starter
package_manager: npm
project_name: sds
hints:
  language_family: js
  team_size: solo
  deployment_target: cloudflare-pages
  ci_provider: github-actions
  ci_default_flow: auto-deploy-on-merge
  bootstrapper_confidence: first-class
  path_taken: custom
  quality_override: false
  self_check_answers:
    typed: true
    from_official_starter: true
    conventions: true
    docs_current: true
    can_judge_agent: true
  has_auth: true
  has_payments: false
  has_realtime: true
  has_ai: false
  has_background_jobs: true
```

### Why this stack

A solo developer building a small single-facility web app in 8 weeks needs login, a database and live updates without assembling them by hand. The PRD requires admin-created email/password accounts, participant moves visible to every user within 5 seconds, and scheduled one-month / one-week reminder emails. The user first took the recommended default, then reconsidered it because scheduled jobs, email sending and offline-safe attendance marks are not built in, and walked the full comparison against T3, Next.js and React Router. None of those include the missing pieces either, while the 10x Astro Starter covers auth, database and live updates through Supabase and passes all four agent-friendly gates, so it was kept deliberately. A scheduler, an email service and offline handling of attendance marks are known manual additions. Deployment stays on the starter's Cloudflare Pages default, with GitHub Actions auto-deploying on merge.

## Pre-scaffold verification

| Signal      | Value                                                        | Severity | Notes                                          |
| ----------- | ------------------------------------------------------------ | -------- | ---------------------------------------------- |
| npm package | not run                                                      | —        | cmd_template is a `git clone`; no npm CLI      |
| GitHub repo | przeprogramowani/10x-astro-starter last pushed 2026-09-12    | fresh    | from card.docs_url                             |

## Scaffold log

**Resolved invocation**: `git clone https://github.com/przeprogramowani/10x-astro-starter .bootstrap-scaffold && cd .bootstrap-scaffold && npm install`
**Strategy**: git-clone
**Exit code**: 0
**Files moved**: 22 top-level entries (.env.example, .github, .gitignore, .husky, .nvmrc, .prettierrc.json, .vscode, AGENTS.md, CLAUDE.md, README.md, astro.config.mjs, components.json, eslint.config.js, node_modules, package-lock.json, package.json, public, scripts, src, supabase, tsconfig.json, wrangler.jsonc)
**Conflicts (.scaffold siblings)**: none
**.gitignore handling**: moved silently (absent in cwd)
**.bootstrap-scaffold cleanup**: deleted (cloned `.git/` removed before move-up)

**Install warnings (EBADENGINE)**: some packages require node `^22.22.3 || ^24.16.0 || >=26.3.0` (local: v24.13.1) and npm `>=10.8.2` (local: 9.6.6). Install completed; upgrading Node to ≥ 24.16 (which ships a newer npm) is recommended. The starter's `.nvmrc` pins the intended version.

## Post-scaffold audit

**Tool**: npm audit --json
**Summary**: 0 CRITICAL, 10 HIGH, 2 MODERATE, 1 LOW
**Direct vs transitive**: 0/1/0/1 direct of total 0/10/2/1 (direct: `wrangler` HIGH, `astro` LOW). All 13 have a non-major fix available (`npm audit fix`).

#### CRITICAL findings

None.

#### HIGH findings

- **wrangler** (direct) 4.16.0 – 4.148.0 — via miniflare. Fix available.
- **miniflare** (transitive) — via sharp, undici. Fix available.
- **@cloudflare/vite-plugin** (transitive) 1.2.3 – 1.63.0 — via miniflare, wrangler. Fix available.
- **undici** (transitive) 7.0.0 – 7.29.0 — multiple DoS, response splitting, cross-user cookie disclosure in shared caches, TLS validation bypass in BalancedPool (GHSA-3wwx-pv8p-q78v, GHSA-2jfj-6hjv-fm6j, GHSA-w293-vg96-wgc3, and others). Fix available.
- **sharp** (transitive) < 0.35.5 — librsvg CVE-2026-96889 (GHSA-wq5f-xc86-pv6w). Fix available.
- **vite** (transitive) 8.3.0 – 8.3.2 — dev-server cross-origin script execution, `server.fs` bypasses; launch-editor Windows escaping issues (GHSA-9jrq-w75r-8gcw, GHSA-r825-w8mm-5pxw, and others). Fix available.
- **devalue** (transitive) ≤ 5.9.2 — serialization CPU/allocation issues, `__proto__` bypass (GHSA-4q55-j62x-fr9h, and others). Fix available.
- **http-cache-semantics** (transitive) ≤ 4.2.0 — cross-user cached response disclosure (GHSA-ch52-4w7c-c8xp). Fix available.
- **brace-expansion** (transitive) — DoS via quadratic / recursive expansion (GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p). Fix available.
- **source-map-js** (transitive) 1.0.0 – 1.2.1 — event-loop DoS (GHSA-68fv-2mgg-jv7q). Fix available.

#### MODERATE findings

- **fast-uri** (transitive) 3.0.0 – 3.1.7 — host case normalization (GHSA-hrr3-gc8f-f4qj). Fix available.
- **smol-toml** (transitive) ≤ 1.8.0 — quadratic parse (GHSA-r4xh-jqrq-34v2). Fix available.

#### LOW / INFO findings

- **astro** (direct) 7.1.0 – 7.3.2 — CSS injection in View Transitions (GHSA-mpr7-6m5w-76rw). Fix available.

## Hints recorded but not acted on

| Hint                     | Value                |
| ------------------------ | -------------------- |
| bootstrapper_confidence  | first-class          |
| quality_override         | false                |
| path_taken               | custom               |
| self_check_answers       | all five true        |
| team_size                | solo                 |
| deployment_target        | cloudflare-pages     |
| ci_provider              | github-actions       |
| ci_default_flow          | auto-deploy-on-merge |
| has_auth                 | true                 |
| has_payments             | false                |
| has_realtime             | true                 |
| has_ai                   | false                |
| has_background_jobs      | true                 |

## Next steps

Next: a future skill will set up agent context (CLAUDE.md, AGENTS.md). For now, your project is scaffolded and verified — happy hacking.

Useful manual steps in the meantime:
- `git init` (if you have not already) to start your own repo history.
- Review any `.scaffold` siblings the conflict policy created and decide which version of each file to keep.
- Address audit findings per your project's risk tolerance — the full breakdown is in this log.
