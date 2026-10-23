---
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
---

## Why this stack

A solo developer building a small single-facility web app in 8 weeks needs login, a database and live updates without assembling them by hand. The PRD requires admin-created email/password accounts, participant moves visible to every user within 5 seconds, and scheduled one-month / one-week reminder emails. The user first took the recommended default, then reconsidered it because scheduled jobs, email sending and offline-safe attendance marks are not built in, and walked the full comparison against T3, Next.js and React Router. None of those include the missing pieces either, while the 10x Astro Starter covers auth, database and live updates through Supabase and passes all four agent-friendly gates, so it was kept deliberately. A scheduler, an email service and offline handling of attendance marks are known manual additions. Deployment stays on the starter's Cloudflare Pages default, with GitHub Actions auto-deploying on merge.
