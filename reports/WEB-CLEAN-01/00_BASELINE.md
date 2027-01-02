# 00 — WEB-CLEAN-01 Baseline

- **Campaign:** `CASMS WEB-CLEAN-01` (Master Prompt 1: legacy cleanup, functional bug hardening, baseline lock before Prompt 2 UI/UX)
- **Date:** 2027-01-02
- **Frontend Repo:** `ShiroSs00/CASMS_Frontend`
  - **Audit Base SHA (`main`):** `63d4779dc6196dbe2d38857ccb7b008c59fdcc6a`
  - **Working Branch:** `fix/web-clean-01` (created from `63d4779dc6196dbe2d38857ccb7b008c59fdcc6a` in clean worktree `d:\capstone\CASMS_Frontend_V31`; user's unrelated dirty mobile branch `fix/feqa-final-20261228-1930` in `d:\capstone\CASMS_Frontend` was untouched)
- **Backend Repo:** `ShiroSs00/CASMS_Backend`
  - **Audit Base SHA (`main`):** `75224c7eec3dd10d4af5170ce825474578cde056` (includes PR #165 `feat/weather-activate-01`)
  - **Backend Changes:** `0` files (read-only contract/DTO verification only)
- **Scope Guardrails:**
  - In scope: `CASMS_WebAdmin`, `CASMS_WebBooking`, `reports/WEB-CLEAN-01/`
  - Out of scope (untouched): `CASMS_MobileApp`, Backend/DB schema, CI/CD deploy pipelines, new UI libraries

## Local Environment
- **OS:** Windows (PowerShell 5.1)
- **Node.js:** `v24.18.0` (matches `engines: >=24.0.0 <25.0.0`)
- **npm:** `11.16.0` (invoked via `npm.cmd`, installed via `npm ci --prefer-offline`)
- **Java:** OpenJDK Temurin `21.0.12.1` LTS
- **PostgreSQL (`psql`):** Not installed on host; no local PostgreSQL listening on `5432`/`5433`
- **Docker:** CLI `29.10.1` present, daemon not running (`//./pipe/docker_engine` unavailable)
- **Owner DB Dump:** None present in workspace (`d:\capstone`)

## Build & Test Commands
- **CASMS_WebAdmin:**
  - `npm run build` (`tsc -b && vite build --mode backend-clean-core`)
  - `npm run lint` (`eslint . --max-warnings 0`)
  - `npm run test:clean-core` (22 suites + new `clean-core-web-clean-01.test.mjs`)
- **CASMS_WebBooking:**
  - `npm run build` (`tsc -b && vite build --mode backend-clean-core`)
  - `npm run lint` (`eslint . --max-warnings 0`)
  - `npm run test:clean-core` (10 suites)
