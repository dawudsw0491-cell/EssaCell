export function formatThousandsInput(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function parseThousandsInput(value: string): number {
  return Number(value.replace(/\./g, ""));
}
