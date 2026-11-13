# UI v2 delivery report

Branch: `ui-v2`, based on `main`. No merge, rebase, push or live Gemini calls were performed. Work was completed by one worker.

## Commits

- `936b134` — design/parity plan before implementation.
- `5bee9c3` — Dexie v2 migration, collections, trash, annotations, portable backup and format adapters.
- `3b23a88` — shared analysis cleanup, filesystem error handling and matching-format reconnection.
- `23963ad` — library, reader, full-screen Settings, speech and PWA intake.
- `ebc1ec2` — touch, persistence, settings, format and screenshot coverage.
- The documentation commit containing this report adds the skill installation, final evidence and handoff.

## Delivered parity

All required A/B/C patterns are implemented: default library rows with five actions; counted drawer; search/sort/groups; collections and trash; book details; native text selection with copy/quote/note/share; persistent highlighted quotes; current-page bookmark; contents/bookmarks/quotes panel; live reading preferences and four themes; reading-only scene/playback sheet; full-screen analysis/music/storage settings. Existing center/edge/swipe and cold-start Back regressions pass.

The coordinator's daily-reading additions include FB2 ZIP, MOBI/AZW3 and CBZ adapters, file/share handlers, Russian-device-voice selection and sentence highlighting, music ducking, JSON backup/import, and approximate visible reading time/session/page statistics. Account/sync remains a reserved section for the parallel cloud branch; no cloud-owned files were changed.

Partial / deliberately deferred:

- MOBI/AZW3 adapters use the existing Foliate engine; no representative files were available for browser validation. EPUB/FB2/TXT/FB2 ZIP/CBZ have generated-fixture browser coverage.
- PDF is deferred after a local generated A4 probe produced approximately 9px phone text, lacked reflow and exposed an incompatible renderer adapter contract. PDF is feasible on the web with dedicated zoom/reflow work; this is not a platform impossibility claim.
- Installed Android share/file affordances and actual Russian voice output need physical-device verification. Automated tests exercise the service-worker POST intake, manifest, and mocked speech lifecycle/highlighting; browsers/OS decide which native affordances appear.
- Backup includes metadata, chapter text, positions, annotations, analyses, collections and settings, but excludes source ebook/audio bytes and cover blobs. Original files must be reimported for Foliate rendering; matching format/hash reconnects preserved records. API keys are excluded unless explicitly selected; restore disables automatic analysis/consent.
- Statistics count visible reading time with a two-minute inactivity cutoff and position changes, not exact physical pages. Speech stops at the chapter boundary. Optional dictionary and exact-match whole-book search highlighting are not implemented.

## Verification

| Check                                             | Result                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| `npm run lint`                                    | Pass                                                                        |
| `npm run typecheck`                               | Pass                                                                        |
| `npm run test`                                    | 116 tests, 18 files passed                                                  |
| `npm run build`                                   | Pass; existing bundle-size advisory and ineffective dynamic-import advisory |
| `npm run test:e2e` with `CAPTURE_V2=1`, port 5283 | 33 passed, 12 old optional visual captures skipped                          |
| `npm run test:e2e:prod`, port 4283                | 2 passed: offline EPUB and share-target intake                              |
| `npm run format:check`                            | Pass                                                                        |

The final one-line Settings flex-direction correction was followed by a rebuild and all four v2 screenshot journeys. Screenshot checks assert viewport overflow and relevant controls, not pixel-perfect golden matching. Unit migration coverage starts from a v1 database and verifies preservation. Quote tests use real CDP long press on TXT, EPUB and FB2, save, reload, inspect highlight and toggle bookmark. Collection/trash and analysis import flows run through their actual UI. Scene-sheet assertions reject import and reanalysis controls.

## Skills and visual evidence

Repeated six requested skills.sh searches. Installed only `mobile-android-design` locally: applied 52px drawer rows, 48px quick actions and the modal drawer pattern. Retained `frontend-design` and `web-design-guidelines`; the plan, four-theme token reuse, named controls and screenshot critique informed the implementation. Uninstalled candidates had no impact. Full findings and measured impact: [SKILLS_REPORT_UI.md](SKILLS_REPORT_UI.md).

All seven local references were viewed. [100 screenshots](screens/v2/README.md) cover 25 states in Pixel 7 and desktop 1440, each in Day and Night; only generated book content is used. Local contact sheets juxtapose references and our interface without committing third-party artwork. The [design document](DESIGN_MOBILE_V2.md) records wireframes, parity, intentional differences and limits.

Existing Foliate ResizeObserver diagnostics remain visible. No physical Android, screen-reader certification or new real 19MB book performance measurement is claimed. The 2,061-chapter search/virtualization regression remains covered.
