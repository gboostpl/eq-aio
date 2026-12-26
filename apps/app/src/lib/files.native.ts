import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import { API_URL } from './config';

export type PickedFile = { name: string; part: Blob };

export const hasCamera = true;

const fromUri = (uri: string, name: string): PickedFile => ({
  name,
  part: new File(uri) as unknown as Blob,
});

export async function pickFile(source: 'file' | 'image' | 'camera' | 'media'): Promise<PickedFile | null> {
  if (source === 'file') {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      copyToCacheDirectory: true,
    });
    const asset = result.assets?.[0];
    return asset ? fromUri(asset.uri, asset.name) : null;
  }
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return null;
  }
  const launch =
    source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const result = await launch({ mediaTypes: source === 'media' ? ['images', 'videos'] : ['images'], quality: 0.7 });
  const asset = result.assets?.[0];
  return asset ? fromUri(asset.uri, asset.fileName ?? 'zdjecie.jpg') : null;
}

export const fileUrl = (path: string) => `${API_URL}${path}`;

export async function openFile(resolve: () => Promise<{ url: string }>) {
  const { url } = await resolve();
  await Linking.openURL(fileUrl(url));
}
