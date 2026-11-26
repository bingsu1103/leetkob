export function isValidSource(source: string | undefined): source is string {
  return (
    source !== undefined &&
    source.trim() !== "" &&
    new TextEncoder().encode(source).length <= 64 * 1024
  );
}
