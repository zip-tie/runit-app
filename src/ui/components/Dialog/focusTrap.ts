/** Which of a dialog's `count` controls Tab goes to from the one at `index` (-1: none of them), round the ends; undefined with none. */
export const nextFocus = (count: number, index: number, back: boolean): number | undefined =>
  count === 0 ? undefined : index < 0 ? (back ? count - 1 : 0) : (index + (back ? count - 1 : 1)) % count
