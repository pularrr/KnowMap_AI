export function normalizeName(value: string) {
  return value.trim().toLowerCase().replaceAll(" ", "-");
}
