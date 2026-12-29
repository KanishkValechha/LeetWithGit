import { browser } from 'wxt/browser';
import type { RuntimeMessageInput } from '../types/messages';

// The background answers with an error message if it could not handle the request.
export async function sendMessage(message: RuntimeMessageInput): Promise<void> {
  const error: unknown = await browser.runtime.sendMessage(message);
  if (typeof error === 'string') throw new Error(error);
}
