const STYLES = { bold: 1, red: 31, green: 32, yellow: 33 } as const;

export type Style = keyof typeof STYLES;

/** Color only helps a person reading a terminal, and `NO_COLOR` is their way to opt out. */
export function supportsColor(): boolean {
  return process.stdout.isTTY === true && !process.env.NO_COLOR;
}

export function paint(style: Style, text: string, color: boolean): string {
  return color ? `\u001b[${STYLES[style]}m${text}\u001b[0m` : text;
}
