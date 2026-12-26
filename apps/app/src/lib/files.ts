import * as DocumentPicker from 'expo-document-picker';
import { API_URL } from './config';

export type PickedFile = { name: string; part: Blob };

export const hasCamera = false;

export async function pickFile(source: 'file' | 'image' | 'camera' | 'media'): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: source === 'file' ? ['image/*', 'application/pdf'] : source === 'media' ? ['image/*', 'video/*'] : ['image/*'],
  });
  const asset = result.assets?.[0];
  return asset?.file ? { name: asset.name, part: asset.file } : null;
}

export const fileUrl = (path: string) => `${API_URL}${path}`;

export async function openFile(resolve: () => Promise<{ url: string }>) {
  // Okno otwieramy w obsłudze kliknięcia, inaczej przeglądarka je zablokuje.
  const tab = window.open('', '_blank');
  try {
    const { url } = await resolve();
    if (tab) tab.location.href = fileUrl(url);
    else window.location.assign(fileUrl(url));
  } catch (error) {
    tab?.close();
    throw error;
  }
}
