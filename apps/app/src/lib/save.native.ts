import { Share } from 'react-native';

/** Na telefonie treść trafia do systemowego arkusza udostępniania. */
export async function saveText(name: string, text: string) {
  await Share.share({ title: name, message: text });
}
