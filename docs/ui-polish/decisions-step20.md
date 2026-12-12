# Decisions, step 20

- C: the learner streak is the REWARDS streak (XP days). Reason: badges, boards, program numbers and Achievements already use it; the activity-day streak counted sign-ins. Rejected: changing Achievements to activity days (would break badges).
- C: totals (`dueTotal`, `releasedTotal`) added to the dashboard function rather than raising the list caps.
- C: migration 0108 edited once before commit (never pushed); test databases were dropped to re-migrate.
