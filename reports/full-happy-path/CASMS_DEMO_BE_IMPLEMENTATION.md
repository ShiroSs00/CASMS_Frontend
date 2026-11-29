# Backend implementation

Branch: codex/full-happy-path-completion. Existing user changes to timing, CORS, production configuration and dataset scripts were preserved.

- DepartureSaleTermsService notifies pending setup requesters through the existing after-commit notification/SSE service after saving terms. No permission, price or transition rule changes.
- GlobalExceptionHandler avoids writing a JSON error envelope after an SSE stream has disconnected or committed. Ordinary IO failures still receive the existing error response.
- JwtAuthenticationFilter rebuilds authentication from the same bearer token during async dispatch. Invalid tokens gain no authorities; authorization matchers are unchanged.
- The pre-existing dataset startup helper's probe timeout was increased from 2 to 30 seconds to allow observed cold Springdoc initialization. This mixed pre-existing helper remains identified separately from task-owned files.

All production changes were built, the backend restarted on real local PostgreSQL, and used by all three accepted UI runs. Targeted handler/JWT regressions passed (14 tests); the final isolated backend selection: 67 tests, PASS; zero failures/errors/skips.

Regression fixture updates follow the current contract: Flyway latest version 153; explicit preparation coordinator; arrival-matched final-port disembarkation window; required Ship Manager confirmation between HR and CRM; actual scheduled activity window before asserting staffing-plan invalidation. No production validation was loosened. Task-owned isolated PostgreSQL runner refuses existing clusters/ports and stops its own cluster in finally. No schema migration was added.
