export class ApiError extends Error {
  readonly validationFields: string[];

  constructor(message: string, readonly status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.validationFields = Array.isArray(details)
      ? details.flatMap((issue: unknown) => {
          if (!issue || typeof issue !== "object" || !("path" in issue)) return [];
          return Array.isArray(issue.path) && typeof issue.path[0] === "string"
            ? [issue.path[0]]
            : [];
        })
      : [];
  }
}
