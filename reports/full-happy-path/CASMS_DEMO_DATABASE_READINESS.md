# PostgreSQL readiness

Actual application database: PostgreSQL 16.15, localhost:5432/casms, 177 public tables. Read-only inventory: baseline 3,410 rows; later 33,633 rows after UI exploration. Provisioning new ships creates deck/cabin/model rows; exploratory data was retained, not deleted. Inventory files remain in Backend reports/full-route-dataset/database-happy-path-{baseline,current}.json.

Backend migration set reaches version 153 with 144 migration files. No schema migration was added. Happy-path business records were created exclusively through real UI; GET assertions/calendar inspection did not write data. No reset, manual SQL patch or direct API mutation was used to make the demo succeed.

Final isolated PostgreSQL/unit regression selection: 67 tests, PASS; zero failures/errors/skips. Four executed Flyway cases cover fresh normal locations, fresh production locations, upgrade from version 129 preserving legacy ship columns, and rejection of unknown checksum drift. Sale-terms and itinerary/staffing integration scenarios run against actual PostgreSQL.

Runner: Backend scripts/run_happy_path_postgres_tests.py. Each invocation initializes a new task-owned target/happy-path-pg-* cluster on loopback port 55475, refuses occupied ports/existing directories, creates empty test databases and stops that exact cluster in finally. postgres-test-run.json records applicationDatabaseTouched=false. It never connects these fixture writes to casms. This is local-demo readiness, not a production database deployment certification.
