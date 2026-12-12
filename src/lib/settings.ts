/**
 * Allow-list and validation for the global settings row, shared by PATCH /api/settings
 * and POST /api/import.
 */
type FieldKind = "string" | "boolean" | "int" | "thresholds" | "theme" | "date";

const MAX_STRING = 200;

export const SETTINGS_FIELD_KINDS: Record<string, FieldKind> = {
  personAName: "string",
  personBName: "string",
  personAColor: "string",
  personBColor: "string",
  teamColor: "string",
  goalsEnabled: "boolean",
  individualGoalsEnabled: "boolean",
  personAWeeklyGoal: "int",
  personBWeeklyGoal: "int",
  activityThresholds: "thresholds",
  defaultChartView: "string",
  defaultGridView: "string",
  isSetupComplete: "boolean",
  projectTitle: "string",
  metric: "string",
  projectGoal: "int",
  deadline: "date",
  startDate: "date",
  passcode: "string",
  theme: "theme",
};

export const ALLOWED_SETTINGS_FIELDS = Object.keys(SETTINGS_FIELD_KINDS);

function validate(kind: FieldKind, value: unknown): boolean {
  switch (kind) {
    case "string":
      return typeof value === "string" && value.length <= MAX_STRING;
    case "boolean":
      return typeof value === "boolean";
    case "int":
      return typeof value === "number" && Number.isInteger(value) && value >= 0;
    case "thresholds":
      return (
        Array.isArray(value) &&
        value.length <= 10 &&
        value.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)
      );
    case "theme":
      return value === "light" || value === "dark";
    case "date":
      return typeof value === "string" && (value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value));
  }
}

export interface SanitizeOptions {
  /** Whether the passcode field may be set (true for PATCH /api/settings, false for imports). */
  allowPasscode: boolean;
}

export interface SanitizeResult {
  data: Record<string, unknown>;
  errors: string[];
}

/**
 * Keeps only allow-listed settings fields. Unknown fields are dropped silently (so old export
 * files still import); known fields with the wrong type are reported as errors.
 */
export function sanitizeSettings(input: unknown, { allowPasscode }: SanitizeOptions): SanitizeResult {
  const data: Record<string, unknown> = {};
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { data, errors: input === undefined || input === null ? [] : ["settings must be an object"] };
  }
  const source = input as Record<string, unknown>;
  for (const field of ALLOWED_SETTINGS_FIELDS) {
    if (field === "passcode" && !allowPasscode) continue;
    if (!(field in source) || source[field] === undefined) continue;
    const value = source[field];
    if (validate(SETTINGS_FIELD_KINDS[field], value)) {
      data[field] = value;
    } else {
      errors.push(`Invalid value for ${field}`);
    }
  }
  return { data, errors };
}

/** Settings fields never shown to clients without a session. */
export const PRIVATE_SETTINGS_FIELDS = ["passcode", "lastVisitIp", "lastVisitDevice", "lastVisitTime"] as const;

export function toPublicSettings<T extends Record<string, unknown>>(row: T): Partial<T> {
  const copy: Record<string, unknown> = { ...row };
  for (const field of PRIVATE_SETTINGS_FIELDS) delete copy[field];
  return copy as Partial<T>;
}
