# 07 — Bundle & Source File Delta

## 1. Source & Test File Count Delta (Before `63d4779d` vs After `fix/web-clean-01`)

| Application | Metric | Before (`63d4779d`) | After (`fix/web-clean-01`) | Delta |
|---|---|---:|---:|---:|
| **CASMS_WebAdmin** | `src/` files | 912 | 156 | **-756 (-82.9%)** |
| **CASMS_WebAdmin** | `tests/` files | 75 | 23 | **-52 (-69.3%)** *(deleted 53 legacy, added 1 new regression suite)* |
| **CASMS_WebBooking** | `src/` files | 224 | 71 | **-153 (-68.3%)** |
| **CASMS_WebBooking** | `tests/` files | 47 | 11 | **-36 (-76.6%)** *(10 active test suites + 1 fixture)* |
| **Total (WebAdmin + WebBooking)** | `src/` files | **1,136** | **227** | **-909 (-80.0%)** |
| **Total (WebAdmin + WebBooking)** | Legacy files deleted (`git rm`) | — | — | **-998 files** |

## 2. Production Bundle Size Delta (`vite build --mode backend-clean-core`)

### CASMS_WebAdmin
| Asset | Before (`63d4779d`) | After (`fix/web-clean-01`) | Delta |
|---|---:|---:|---:|
| Modules transformed | 2,454 | 2,440 | -14 |
| `dist/assets/index-*.js` (raw) | 3,057.53 kB | 2,885.58 kB | **-171.95 kB (-5.6%)** |
| `dist/assets/index-*.js` (gzip) | 730.05 kB | 716.05 kB | **-14.00 kB (-1.9%)** |
| `dist/assets/index-*.css` (raw / gzip) | 179.19 kB / 30.98 kB | 179.19 kB / 30.89 kB | 0.00 kB / -0.09 kB |

*(Note: Immediately after legacy deletion and before adding F01–F04 hardening code, WebAdmin JS was 2,871.80 kB raw / 712.45 kB gzip; F01–F04 added +13.78 kB raw / +3.60 kB gzip for strict decoders, keyed state, and canonical pagination.)*

### CASMS_WebBooking
| Asset | Before (`63d4779d`) | After (`fix/web-clean-01`) | Delta |
|---|---:|---:|---:|
| Modules transformed | 169 | 169 | 0 |
| `dist/assets/index-*.js` (raw / gzip) | 731.24 kB / 203.58 kB | 731.24 kB / 203.58 kB | 0.00 kB |
| `dist/assets/clean-core-*.js` (raw / gzip) | 646.70 kB / 163.45 kB | 646.70 kB / 163.45 kB | 0.00 kB |
| `dist/assets/index-*.css` (raw / gzip) | 91.80 kB / 17.36 kB | 91.80 kB / 17.36 kB | 0.00 kB |
| `dist/assets/clean-core-*.css` (raw / gzip) | 21.82 kB / 4.43 kB | 21.82 kB / 4.43 kB | 0.00 kB |

*(WebBooking's Clean Core entry was already isolated from legacy islands at runtime, so deleting 153 dead legacy src files reduced TypeScript/ESLint surface by 68.3% with zero runtime bundle regression.)*
