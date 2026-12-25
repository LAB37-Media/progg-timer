export default function qrcode(
  version: number,
  level: string,
): {
  addData(text: string, type: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
};
