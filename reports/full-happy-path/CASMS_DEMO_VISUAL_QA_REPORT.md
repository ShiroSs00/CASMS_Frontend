# Visual QA — completed within demo scope

Final evidence: `CASMS_WebAdmin/artifacts/happy-path/AUDIT-1795956132630`.

Manually inspected all 24 final Admin viewport screenshots: ADMIN, SHIP_MANAGER, HR_MANAGER, ACTIVITY_SERVICE_MANAGER, CRUISE_MANAGER and OPERATIONS_MANAGER at 1280×720, 1366×768, 1440×900 and 1920×1080. Also inspected all four final public Booking full-page captures at those sizes. The visible identity is the same fresh ship/departure from accepted run DEMO-1795955313104. Labels, price 3,900,000 VND, benefits, tour price 500,000 VND, service price 250,000 VND, cabin image and physical 3D ship render correctly. No serious overlap, unreadable labels or horizontal overflow was observed. Admin tabs wrap at narrower desktop widths.

All seven live role/public audit tests passed, including label/fit checks and no unexpected business writes. Ship Manager keyboard dismissal preserves an unsaved rename until explicit discard. Operations captures wait for dependent reads to settle; HR approval copy correctly points to departure-readiness checking rather than implying the whole cruise is ready. Role sessions recorded zero unexpected browser/network errors.

Earlier captures with loading text or fixed-navigation scroll artifacts are superseded and excluded from final evidence. Full Admin screenshots are supplied but manual image-review coverage is the 24 viewport captures and four full public captures stated above. The required manual Impeccable source scan returned [] with exit 0; it does not replace visual review. No blanket scan ignores were added.

Limitations: desktop sizes above only; no mobile viewport or blanket WCAG certification is claimed. No design deviation or new primitive/library was introduced.
