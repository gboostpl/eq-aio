import * as Linking from 'expo-linking';

/** Adres powrotu z e-maila: https://… w web, eqaio://… w aplikacji. */
export const appUrl = (path: string) => Linking.createURL(path);
