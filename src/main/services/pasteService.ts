import { clipboard } from 'electron';
import type { LimeSettings } from '../../shared/types';
import { sendCtrlV } from './win32Native';

export class PasteService {
  private getSettings: () => LimeSettings;

  constructor(getSettings: () => LimeSettings) {
    this.getSettings = getSettings;
  }

  async pasteText(text: string): Promise<boolean> {
    if (!text) return false;
    const preserve = this.getSettings().preserveClipboard;
    const previousText = preserve ? clipboard.readText() : null;
    const previousHtml = preserve ? clipboard.readHTML() : null;

    clipboard.writeText(text);
    await new Promise((r) => setTimeout(r, 75));
    const ok = sendCtrlV();

    if (preserve && (previousText || previousHtml)) {
      setTimeout(() => {
        try {
          if (previousHtml && previousText) {
            clipboard.write({ text: previousText, html: previousHtml });
          } else if (previousText) {
            clipboard.writeText(previousText);
          }
        } catch {
          // ignore restore failure
        }
      }, 280);
    }

    return ok;
  }

  copyText(text: string): void {
    clipboard.writeText(text);
  }
}
