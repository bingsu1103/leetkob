import type { OperationEvent } from "../domain/operations.model.js";

export type LogService = "api" | "worker";
export type WriteLine = (line: string) => void;
export type LogFields = Record<string, string | number | null | undefined>;
export type LogEvent = (event: OperationEvent) => void;

export function createLog(
  service: LogService,
  write: WriteLine = (line) => console.log(line),
) {
  return (
    level: "info" | "error",
    event: string,
    id: string,
    fields: LogFields = {},
    time = new Date().toISOString(),
  ): void => {
    write(JSON.stringify({ time, level, service, event, id, ...fields }));
  };
}

export function createEventLog(
  service: LogService,
  write?: WriteLine,
): LogEvent {
  const log = createLog(service, write);
  return (event) =>
    log(
      event.kind === "judge.failed" ? "error" : "info",
      event.kind,
      event.traceId,
      {
        requestId: event.requestId ?? undefined,
        durationMs: event.durationMs,
        ...event.attributes,
      },
      event.occurredAt,
    );
}
