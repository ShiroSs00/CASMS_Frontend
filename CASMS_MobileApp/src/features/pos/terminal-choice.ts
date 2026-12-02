import { uuid } from './pos-contracts';

export type TerminalIdentity = { terminalId: string; shipId: string; areaId: string; cruiseId: string };
export type LabeledTerminalChoice = TerminalIdentity & {
  name: string;
  code: string;
  shipName?: string | null;
  areaName?: string | null;
  cruiseName?: string | null;
};

/** Short human-readable reference suffix for disambiguation without exposing raw UUIDs prominently. */
export function shortRef(id: string) {
  return id.slice(-6).toUpperCase();
}

/** Detect if two terminal choices would look visually identical without extra disambiguation references. */
export function hasAmbiguousTerminalLabels(rows: readonly LabeledTerminalChoice[]) {
  const seen = new Set<string>();
  for (const row of rows) {
    const signature = [
      row.name.trim().toLowerCase(),
      row.code.trim().toLowerCase(),
      (row.areaName ?? '').trim().toLowerCase(),
      (row.cruiseName ?? '').trim().toLowerCase(),
      (row.shipName ?? '').trim().toLowerCase(),
    ].join('|');
    if (seen.has(signature)) return true;
    seen.add(signature);
  }
  return false;
}

/** Physical terminal, ship, operating area and voyage form one selectable context. */
export function terminalChoiceKey(choice: TerminalIdentity) {
  return [choice.terminalId, choice.shipId, choice.areaId, choice.cruiseId]
    .map(value => uuid.parse(value).toLowerCase()).join(':');
}

export function selectedTerminalChoice<T extends TerminalIdentity>(rows: readonly T[], key: string) {
  return key ? rows.find(row => terminalChoiceKey(row) === key) : undefined;
}

export function terminalChoiceItems(rows: readonly LabeledTerminalChoice[]) {
  const labels = rows.map(row => `${row.name} · ${row.code} · ${row.areaName?.trim() || `Khu vực chưa có tên (${row.areaId})`} · ${row.cruiseName?.trim() || `Chuyến ${row.cruiseId}`}`);
  return rows.map((row, index) => ({
    id: terminalChoiceKey(row),
    label: labels.some((label, other) => other !== index && label === labels[index])
      ? `${labels[index]} · Tàu ${row.shipId} · Khu vực ${row.areaId} · Chuyến ${row.cruiseId}` : labels[index],
  }));
}
