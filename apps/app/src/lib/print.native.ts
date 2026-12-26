import * as Print from 'expo-print';

export async function printHtml(html: string) {
  await Print.printAsync({ html });
}
