# Household Expense Tracker

A mobile-first, multi-user household finance app (Web, PWA & Android APK via Capacitor) for tracking shared household spending, budgets, bills, savings goals, and debts.

## Current Tech Stack

- **Frontend (`apps/web`):** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, shadcn (`base-nova` / `@base-ui/react`), Framer Motion, Recharts, SWR, `@ducanh2912/next-pwa`.
- **Backend:** Next.js Server Actions + Route Handlers with AWS Cognito JWT verification (`aws-jwt-verify`) and household membership/role enforcement.
- **Database & Storage:** Amazon DynamoDB single-table design (`HouseholdFinance`, `GSI1`, tag partitions `HOUSEHOLD#<id>#TAG#<tag>`, IST `MONTHLY_SUMMARY#YYYY-MM`), Amazon S3 presigned receipt URLs.
- **AI & Integrations:** Google Gemini 2.5 Flash/Pro (AI Advisor chat, receipt scanner, natural-language quick-add, voice transcription), Telegram bot webhook.
- **Android APK (`apps/web/android`):** Capacitor 8 wrapper (`com.household.tracker`) pointing at the live Vercel deployment (`https://household-expense-tracker-web.vercel.app`).
- **Infrastructure (`infra`):** AWS CDK v2 (TypeScript) managing DynamoDB, Cognito User Pool + Google OAuth, and S3.

## Key Commands

```bash
# Install dependencies
npm install

# Run web app locally (requires apps/web/.env.local)
cd apps/web && npm run dev

# Typecheck, lint, and unit tests
cd apps/web && npm run typecheck && npm run lint && npm test
```

## Architecture Notes

- Every household-scoped Server Action verifies both the Cognito JWT and household membership/role.
- Monetary summaries (`MONTHLY_SUMMARY#YYYY-MM`) and queries use **IST (Asia/Kolkata, UTC+5:30)**.
- Transaction create, edit (including cross-month date moves, split updates, and tag partition sync), and delete run atomically inside DynamoDB `TransactWriteCommand`.
- All `/api/ai/*` endpoints require a valid Cognito `Authorization: Bearer <idToken>` header.
- Set `TELEGRAM_WEBHOOK_SECRET` on the server to enforce `x-telegram-bot-api-secret-token` verification on `/api/telegram/webhook`.
