/** W przeglądarce nie wysyłamy push – powiadomienia są w skrzynce i e-mailem. */
export async function registerPush(): Promise<'ok' | 'denied' | 'unavailable'> {
  return 'unavailable';
}
export const listenPushLinks = (_open: (link: string) => void): (() => void) => () => {};
