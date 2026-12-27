/** A self-contained console command; its report is deliberately opaque to the dashboard. */
export function inspectExperiments(names?:Record<string,string>): unknown;
export const experimentInspectCommand: string;

export const historicalExperimentInspectCommand: string;
