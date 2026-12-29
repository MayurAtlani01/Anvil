/** Leaves out blank options and keeps pointing at the same right answer. null = that answer is blank or missing. */
export function keepFilledOptions(
  options: readonly unknown[],
  correctOptionIndex: unknown,
): { options: string[]; correctOptionIndex: number | null } {
  const filled = options
    .map((option, index) => ({ text: typeof option === 'string' ? option.trim() : '', index }))
    .filter((option) => option.text);
  const correct = filled.findIndex((option) => option.index === correctOptionIndex);
  return { options: filled.map((option) => option.text), correctOptionIndex: correct < 0 ? null : correct };
}
