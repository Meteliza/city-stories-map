export function capitalizeFirstCharacter(value: string): string {
  const codePoints = Array.from(value);
  if (codePoints.length === 0) return value;
  return `${codePoints[0].toLocaleUpperCase("fr")}${codePoints.slice(1).join("")}`;
}
